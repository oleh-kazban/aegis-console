// `@aegis/module-api/server/testing`: what a module's server tests need from core.
import type { FastifyInstance } from 'fastify';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Test-only: types a module's client factory as the web entry does (`ModuleApiClient`).
// eslint-disable-next-line @nx/enforce-module-boundaries -- test-only type import
import type { HttpClient } from '@aegis/api-client';
import type { UserRole } from '@aegis/api-contracts';
import { type DsmDatabase, initDatabase } from '@aegis/database';

import { signSession } from '../../__fixtures__/session-token';
import {
  normalise,
  recordClientCalls,
  unregisteredCalls,
} from '../../app/__fixtures__/client-routes';
import { buildApp, type BuildAppOptions } from '../../app/app';
import { loadEnv } from '../../config/env';
import { insertServer } from '../../services/modules/__fixtures__/module-server';
import { FakeProcessManager } from '../../services/server/__fixtures__/fake-process-manager';

export { type DatabaseInstance, initDatabase } from '@aegis/database';

type ClientMethods = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'postBinary' | 'getBlob';

export type ModuleTestEntry = NonNullable<BuildAppOptions['modules']>[number];

export type ModuleTestApp = {
  app: FastifyInstance;
  db: DsmDatabase;
  /** The data directory of the app, removed by `close`. */
  dataDir: string;
  authHeader(role?: string): { authorization: string };
  addServer(id: string, installPath?: string): void;
  /** `name: METHOD /path` for every call of a module's client factory that no route answers. */
  unregisteredClientCalls(factory: (client: Pick<HttpClient, ClientMethods>) => object): string[];
  close(): Promise<void>;
};

/** Starts the real app with the given modules, an in-memory database and a temporary data folder. */
export async function createModuleTestApp(...entries: ModuleTestEntry[]): Promise<ModuleTestApp> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'aegis-module-test-'));
  const database = initDatabase({ dbPath: ':memory:' });
  const app = buildApp({
    config: loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
      DSM_DATA_DIR: dataDir,
    }),
    db: database,
    processManager: new FakeProcessManager(),
    skipLifecycleReconcile: true,
    modules: entries,
  });
  const routes = new Set<string>();
  app.addHook('onRoute', route => {
    for (const method of [route.method].flat()) routes.add(normalise(method, route.url));
  });
  await app.ready();

  return {
    app,
    db: database.db,
    dataDir,
    authHeader: (role = 'admin') => ({
      authorization: `Bearer ${signSession(app, { role: role as UserRole }).accessToken}`,
    }),
    addServer: (id, installPath = dataDir) => insertServer(database, id, installPath),
    unregisteredClientCalls: factory => {
      const { calls } = recordClientCalls({
        client: factory as unknown as (client: never) => Record<string, unknown>,
      });
      return unregisteredCalls(calls, routes);
    },
    close: async () => {
      await app.close();
      database.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
