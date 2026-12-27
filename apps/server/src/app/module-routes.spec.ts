import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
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
      kind: 'server_backup',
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

  const appCall = (role: string | null = 'admin', method: 'GET' | 'POST' = 'GET') =>
    app.inject({
      method,
      url: `/api/v1/modules/${FAKE_MODULE_ID}/ping`,
      headers: role ? bearer(role) : {},
    });

  it.each(['root', 'admin'])('serves an appliance route to %s while Off', async role => {
    await setState('off');

    expect((await appCall(role)).json()).toEqual({ pong: true });
    expect((await appCall(role, 'POST')).statusCode).toBe(200);
  });

  it('serves an appliance route with no server registered', async () => {
    const empty = initDatabase({ dbPath: ':memory:' });
    const other = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: path.join(root, 'empty'),
      }),
      db: empty,
      processManager: new FakeProcessManager(),
      modules: [fake.entry],
    });
    await other.ready();

    const res = await other.inject({
      url: `/api/v1/modules/${FAKE_MODULE_ID}/ping`,
      headers: { authorization: `Bearer ${signSession(other, { role: 'admin' }).accessToken}` },
    });
    await other.close();
    empty.close();

    expect(res.statusCode).toBe(200);
  });

  it.each([
    [null, 401],
    ['viewer', 403],
    ['setup', 403],
  ])('refuses role %s on an appliance route before any module code', async (role, status) => {
    const res = await appCall(role);

    expect(res.statusCode).toBe(status);
    expect(fake.hook).not.toHaveBeenCalled();
    expect(fake.handler).not.toHaveBeenCalled();
  });

  it('answers 404 for a module that is not in the build', async () => {
    const res = await app.inject({ url: '/api/v1/modules/other/ping', headers: bearer('admin') });

    expect(res.statusCode).toBe(404);
  });

  it.each(['routes', 'appRoutes'] as const)('starts with only %s', async name => {
    const other = build([
      { manifest: fake.entry.manifest, part: { [name]: fake.entry.part[name] } },
    ]);

    await expect(Promise.resolve(other.ready())).resolves.toBeDefined();
    await other.close();
  });

  it.each([{}, { appRoutes: 'nope' }, { routes: async () => undefined, appRoutes: {} }])(
    'refuses to start, naming the module, for the server part %o',
    part => {
      expect(() => build([{ manifest: fake.entry.manifest, part }])).toThrow(FAKE_MODULE_ID);
    },
  );

  it.each(['routes', 'appRoutes'] as const)(
    'refuses to start when %s takes its root, leaves its prefix or uses "?"',
    async name => {
      for (const url of ['/', '', 'outside', '/a?b']) {
        const plugin: FastifyPluginAsync = async scope => {
          scope.put(url, async () => ({}));
        };
        const other = build([{ manifest: fake.entry.manifest, part: { [name]: plugin } }]);

        await expect(Promise.resolve(other.ready()), url).rejects.toThrow(
          new RegExp(`${FAKE_MODULE_ID}.*cannot register the route|already declared`),
        );
        await other.close();
      }
    },
  );

  const withFolder = (id: string, dataFolder: string | undefined, seen: string[] = []) => ({
    manifest: { ...fake.entry.manifest, id, dataFolder },
    part: {
      appRoutes: (async (_scope, context: { dataDir: string }) => {
        seen.push(context.dataDir);
      }) as FastifyPluginAsync<{ dataDir: string }>,
    },
  });

  it.each([
    [undefined, ['modules', 'alpha']],
    ['maps', ['maps']],
  ])('gives a module with data folder %s its own directory, not created', async (name, parts) => {
    const seen: string[] = [];
    const other = build([withFolder('alpha', name, seen)]);
    await other.ready();
    await other.close();

    expect(seen).toEqual([path.join(root, 'data', ...parts)]);
    expect(existsSync(seen[0])).toBe(false);
  });

  it.each(['database', 'backups', 'archives', 'steamcmd', 'modules', '..', 'a/b', 'a\\b', ''])(
    'refuses to start with the data folder "%s"',
    folder => {
      expect(() => build([withFolder('alpha', folder)])).toThrow('alpha');
    },
  );

  it('refuses a data folder that another module names', () => {
    expect(() => build([withFolder('alpha', 'maps'), withFolder('beta', 'maps')])).toThrow('beta');
  });

  it('tells a module which map layers are inactive on a server', async () => {
    type Layers = (server: { id: string; installPath: string }) => Set<string>;
    let layers: Layers | undefined;
    const appRoutes: FastifyPluginAsync<{ inactiveMapLayerIds: Layers }> = async (
      _scope,
      context,
    ) => {
      layers = context.inactiveMapLayerIds;
    };
    const manifest = { ...fake.entry.manifest, mapLayerIds: ['fake-zones'] };
    const other = build([{ manifest, part: { appRoutes } }]);
    await other.ready();

    const inactive = layers?.({ id: SERVER_ID, installPath: root });
    await other.close();

    expect([...(inactive ?? [])]).toEqual(['fake-zones']);
  });
});
