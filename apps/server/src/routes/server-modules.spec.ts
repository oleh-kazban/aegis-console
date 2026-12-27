import type { FastifyInstance } from 'fastify';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { serverModuleSchema, serverModulesResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, serverModuleSettings } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp, type BuildAppOptions } from '../app/app';
import { loadEnv } from '../config/env';
import {
  insertMod,
  insertServer,
  MISSION,
  writeAddon,
  writeFileAt,
} from '../services/modules/__fixtures__/module-server';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const UNKNOWN_ID = '99999999-9999-4999-a999-999999999999';
const LIST = `/api/v1/servers/${SERVER_ID}/modules`;
const ONE = `${LIST}/fake-ai`;
const fake = (id: string, addons: string[]) => ({
  manifest: { id, name: { 'en-US': id, 'uk-UA': id }, requires: { addons }, mapLayerIds: [] },
});
const FAKES = [fake('fake-ai', ['ai_scripts.pbo']), fake('fake-plain', [])];
// The second module requires no addon, so it is always detected.
const PLAIN = { id: 'fake-plain', state: 'auto', detected: true, active: true };

/** Every entry under a folder with its content and modification time. */
function snapshot(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map(entry => {
      const full = path.join(entry.parentPath, entry.name);
      // The type comes from the listing, so no path is checked before it is read.
      const content = entry.isFile() ? readFileSync(full, 'utf8') : '';
      return `${path.relative(dir, full)}|${statSync(full).mtimeMs}|${content}`;
    })
    .sort();
}

describe('server module routes (DSM-00394)', () => {
  let root: string;
  let install: string;
  let db: DatabaseInstance;
  let app: FastifyInstance;

  const start = async (modules: BuildAppOptions['modules'] = FAKES) => {
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: path.join(root, 'data'),
      }),
      db,
      processManager: new FakeProcessManager(),
      modules,
    });
    await app.ready();
  };
  const bearer = (role: string) => ({
    authorization: `Bearer ${signSession(app, { sub: 'u', role }).accessToken}`,
  });
  const get = (url = LIST, role = 'admin') =>
    app.inject({ method: 'GET', url, headers: bearer(role) });
  const put = (payload: object | undefined, url = ONE, role = 'admin') =>
    app.inject({ method: 'PUT', url, headers: bearer(role), payload });
  const rows = () => db.db.select().from(serverModuleSettings).all();

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'aegis-module-api-'));
    install = path.join(root, 'server');
    writeAddon(install, '@Expansion');
    writeFileAt(install, 'profiles/DayZServer.ADM');
    writeFileAt(install, `mpmissions/${MISSION}/db/types.xml`, '<types/>');
    db = initDatabase({ dbPath: path.join(root, 'aegis.db') });
    insertServer(db, SERVER_ID, install);
    insertMod(db, SERVER_ID, '@Expansion');
    await start();
  });

  afterEach(async () => {
    await app.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(['root', 'admin'])('lists the modules of a server for %s', async role => {
    const res = await get(LIST, role);

    expect(res.statusCode).toBe(200);
    expect(serverModulesResponseSchema.parse(res.json())).toEqual({
      modules: [{ id: 'fake-ai', state: 'auto', detected: true, active: true }, PLAIN],
    });
  });

  it.each([
    ['off', false],
    ['on', true],
    ['auto', true],
  ] as const)('answers a PUT of %s with the new item, and a GET agrees', async (state, active) => {
    const expected = { id: 'fake-ai', state, detected: true, active };

    const first = await put({ state });
    const again = await put({ state });

    expect([first.statusCode, again.statusCode]).toEqual([200, 200]);
    expect(serverModuleSchema.parse(first.json())).toEqual(expected);
    expect(again.json()).toEqual(expected);
    expect((await get()).json()).toEqual({ modules: [expected, PLAIN] });
  });

  it('returns to the stored-nothing behaviour on auto', async () => {
    await put({ state: 'off' });
    await put({ state: 'auto' });

    expect(rows()).toEqual([]);
  });

  it('keeps the state across a restart', async () => {
    await put({ state: 'off' });
    await app.close();
    db.close();
    db = initDatabase({ dbPath: path.join(root, 'aegis.db') });
    await start();

    expect((await get()).json().modules[0]).toMatchObject({ state: 'off', active: false });
  });

  it.each([
    ['no body', undefined],
    ['no state', {}],
    ['an unknown state', { state: 'enabled' }],
    ['a null state', { state: null }],
    ['an extra field', { state: 'off', detected: true }],
  ])('answers 400 to a PUT with %s and changes nothing', async (_name, payload) => {
    await put({ state: 'on' });

    const res = await put(payload);

    expect(res.statusCode).toBe(400);
    expect(res.json().errorCode).toBe('VALIDATION_FAILED');
    expect(rows()).toMatchObject([{ state: 'on' }]);
  });

  it.each(['unknown', 'Fake-AI', '%2E%2E%2Ffake-ai', 'fake-ai%00'])(
    'answers 404 MODULE_UNAVAILABLE to a PUT for module %s and stores nothing',
    async moduleId => {
      const res = await put({ state: 'on' }, `${LIST}/${moduleId}`);

      expect(res.statusCode).toBe(404);
      expect(res.json().errorCode).toBe('MODULE_UNAVAILABLE');
      expect(rows()).toEqual([]);
    },
  );

  it.each([
    ['GET', ''],
    ['PUT', '/fake-ai'],
  ] as const)('answers %s for an unknown server with SERVER_NOT_FOUND', async (method, tail) => {
    const res = await app.inject({
      method,
      url: `/api/v1/servers/${UNKNOWN_ID}/modules${tail}`,
      headers: bearer('admin'),
      payload: method === 'PUT' ? { state: 'on' } : undefined,
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().errorCode).toBe('SERVER_NOT_FOUND');
    expect(rows()).toEqual([]);
  });

  it.each([
    ['GET', LIST],
    ['PUT', ONE],
  ] as const)('refuses %s without a session or without the role', async (method, url) => {
    const payload = method === 'PUT' ? { state: 'off' } : undefined;

    const anonymous = await app.inject({ method, url, payload });
    const viewer = await app.inject({ method, url, payload, headers: bearer('viewer') });

    expect(anonymous.statusCode).toBe(401);
    expect(viewer.statusCode).toBe(403);
    expect(viewer.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    expect(rows()).toEqual([]);
  });

  it('accepts the state PUT while the server is backed up', async () => {
    let release: () => void = () => undefined;
    app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId: SERVER_ID,
      lockedServerIds: [SERVER_ID],
      label: 'Backup',
      run: () => new Promise<void>(resolve => (release = resolve)),
    });

    const res = await put({ state: 'off' });
    await Promise.resolve();
    release();

    expect(res.statusCode).toBe(200);
    expect(rows()).toMatchObject([{ state: 'off' }]);
  });

  it('changes nothing in the server folders on any read or state change', async () => {
    const before = snapshot(install);

    await get();
    for (const state of ['on', 'off', 'auto']) {
      expect((await put({ state })).statusCode).toBe(200);
      await get();
    }

    expect(snapshot(install)).toEqual(before);
  });

  it('removes the states when the server is deleted', async () => {
    await put({ state: 'off' });

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${SERVER_ID}`,
      headers: bearer('admin'),
    });

    expect(res.statusCode).toBe(200);
    expect(rows()).toEqual([]);
  });

  it('lists no modules in a build without modules', async () => {
    await app.close();
    await start([]);

    const res = await get();

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ modules: [] });
  });
});
