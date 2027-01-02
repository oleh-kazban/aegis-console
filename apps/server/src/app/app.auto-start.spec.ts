import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, type Server, servers } from '@aegis/database';

import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

import { buildApp } from './app';

const SERVER_ID = '88888888-8888-4888-a888-888888888888';

let app: FastifyInstance;
let db: DatabaseInstance;
let processes: FakeProcessManager;

async function startApp(values: Partial<Server>, readinessProbe: () => Promise<boolean>) {
  db = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  db.db
    .insert(servers)
    .values({
      id: SERVER_ID,
      name: 'Unattended',
      installPath: process.platform === 'win32' ? 'C:\\DayZServer' : '/opt/dayz',
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      createdAt: now,
      updatedAt: now,
      ...values,
    })
    .run();
  processes = new FakeProcessManager();
  app = buildApp({
    config: loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
    }),
    db,
    processManager: processes,
    readinessProbe,
  });
  await app.ready();
}

const records = () => app.auditLog.list({ page: 1, failedSignIns: 'true' }).entries;

afterEach(async () => {
  await app.close();
  db.close();
});

describe('unattended running in the app (DSM-00417/00418)', () => {
  it('is ready while an automatic start is still waiting', async () => {
    await startApp({ startWithAegis: true }, () => new Promise<boolean>(() => undefined));

    expect(processes.spawnCalls).toEqual([]);
  });

  it('starts a switched-on server and audits it as a system action', async () => {
    await startApp({ startWithAegis: true }, async () => false);

    await vi.waitFor(() =>
      expect(records()[0]).toMatchObject({
        action: 'serverAutoStart',
        actorType: 'system',
        serverId: SERVER_ID,
        serverName: 'Unattended',
      }),
    );
    expect(processes.spawnCalls).toHaveLength(1);
  });

  it('audits why an automatic start did not happen', async () => {
    await startApp({ startWithAegis: true }, async () => true);

    await vi.waitFor(() =>
      expect(records()[0]).toMatchObject({
        action: 'serverAutoStartFailed',
        actorType: 'system',
        details: { reason: 'port_in_use' },
      }),
    );
  });

  it('passes a crash found at startup to the auto-restart policy', async () => {
    await startApp(
      {
        autoRestart: true,
        status: 'running',
        processPid: 4242,
        processStartToken: 'token-4242',
        processStartedAt: new Date(1_000),
      },
      async () => false,
    );

    expect(records()[0]).toMatchObject({ action: 'serverCrash', serverId: SERVER_ID });
    expect(
      db.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get()?.autoRestartDueAt,
    ).toBeInstanceOf(Date);
  });
});
