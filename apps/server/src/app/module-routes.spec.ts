import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { loadEnv } from '../config/env';
import {
  insertMod,
  insertServer,
  writeAddon,
} from '../services/modules/__fixtures__/module-server';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

import { createFakeModule, FAKE_MODULE_ID } from './__fixtures__/fake-module';
import { buildApp, type BuildAppOptions } from './app';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const UNKNOWN_ID = '99999999-9999-4999-a999-999999999999';

describe('module routes gate', () => {
  let root: string;
  let db: DatabaseInstance;
  let app: FastifyInstance;
  let fake: ReturnType<typeof createFakeModule>;

  const build = (modules: BuildAppOptions['modules']) =>
    buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: path.join(root, 'data'),
      }),
      db,
      processManager: new FakeProcessManager(),
      modules,
    });
  const bearer = (role: string) => ({
    authorization: `Bearer ${signSession(app, { sub: 'u', role }).accessToken}`,
  });
  const call = (method: 'GET' | 'POST', role: string | null = 'admin', serverId = SERVER_ID) =>
    app.inject({
      method,
      url: `/api/v1/servers/${serverId}/modules/${FAKE_MODULE_ID}/ping`,
      headers: role ? bearer(role) : {},
    });
  const setState = async (state: 'auto' | 'on' | 'off') => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/v1/servers/${SERVER_ID}/modules/${FAKE_MODULE_ID}`,
      headers: bearer('admin'),
      payload: { state },
    });
    expect(res.statusCode).toBe(200);
  };

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'aegis-module-routes-'));
    db = initDatabase({ dbPath: ':memory:' });
    insertServer(db, SERVER_ID, root);
    fake = createFakeModule();
    app = build([fake.entry]);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(['GET', 'POST'] as const)(
    'answers %s with 404 MODULE_UNAVAILABLE and runs nothing of the module while inactive',
    async method => {
      const res = await call(method);

      expect(res.statusCode).toBe(404);
      expect(res.json().errorCode).toBe('MODULE_UNAVAILABLE');
      expect(fake.handler).not.toHaveBeenCalled();
      expect(fake.hook).not.toHaveBeenCalled();
    },
  );

  it.each(['root', 'admin'])('reaches the handler for %s while active', async role => {
    await setState('on');

    const res = await call('GET', role);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ pong: true });
    expect(fake.handler).toHaveBeenCalledTimes(1);
  });

  it('is active in auto once a loaded mod has the required addon', async () => {
    writeAddon(root, '@Fake', 'fake.pbo');
    insertMod(db, SERVER_ID, '@Fake');

    expect((await call('GET')).statusCode).toBe(200);
  });

  it('applies a state change on the next request', async () => {
    await setState('on');
    expect((await call('GET')).statusCode).toBe(200);

    await setState('off');
    expect((await call('GET')).statusCode).toBe(404);
  });

  it.each(['on', 'off'] as const)(
    'answers 401 without a session and 403 without the role when %s',
    async state => {
      await setState(state);

      expect((await call('GET', null)).statusCode).toBe(401);
      const viewer = await call('GET', 'viewer');
      expect(viewer.statusCode).toBe(403);
      expect(viewer.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
      expect(fake.hook).not.toHaveBeenCalled();
      expect(fake.handler).not.toHaveBeenCalled();
    },
  );

  it('answers 404 SERVER_NOT_FOUND for an unknown server', async () => {
    const res = await call('GET', 'admin', UNKNOWN_ID);

    expect(res.statusCode).toBe(404);
    expect(res.json().errorCode).toBe('SERVER_NOT_FOUND');
    expect(fake.handler).not.toHaveBeenCalled();
  });

  it('refuses a module write during a backup and still serves its reads', async () => {
    await setState('on');
    let release: () => void = () => undefined;
    app.taskRegistry.startBackupTask({
      serverId: SERVER_ID,
      lockedServerIds: [SERVER_ID],
      label: 'Backup',
      run: () => new Promise<void>(resolve => (release = resolve)),
    });

    const write = await call('POST');
    const read = await call('GET');
    // The state PUT is a core write that stays open during a backup.
    await setState('off');
    await Promise.resolve();
    release();

    expect(write.statusCode).toBe(409);
    expect(write.json().errorCode).toBe('SERVER_BACKUP_IN_PROGRESS');
    expect(read.statusCode).toBe(200);
    expect(fake.handler).toHaveBeenCalledTimes(1);
  });

  it.each(['/', ''])('refuses to start when a module takes its root path %j', async url => {
    const routes: FastifyPluginAsync = async scope => {
      scope.put(url, async () => ({}));
    };

    const other = build([{ manifest: fake.entry.manifest, part: { routes } }]);

    await expect(other.ready()).rejects.toThrow(/cannot register the route|already declared/);
    await other.close();
  });

  it('refuses to start when a module server part has no routes plugin', () => {
    expect(() => build([{ manifest: fake.entry.manifest, part: {} }])).toThrow(/routes/);
  });
});
