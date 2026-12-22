import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { initDatabase, type Server, servers } from '@aegis/database';

import type { SteamRunnerService } from './steam-runner.service';
import { assertServerIdleForSteamCmdTask } from './task-start-guard';

describe('assertServerIdleForSteamCmdTask', () => {
  let tmpDir: string;
  let dbInst: ReturnType<typeof initDatabase>;
  let server: Server;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-start-guard-'));
    dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    const now = new Date();
    server = dbInst.db
      .insert(servers)
      .values({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Chernarus',
        installPath: tmpDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
  });

  afterEach(() => {
    dbInst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const check = (busy: boolean, row: Server = server) =>
    assertServerIdleForSteamCmdTask({
      db: dbInst.db,
      runner: { isBusy: () => busy } as unknown as SteamRunnerService,
      server: row,
      message: 'locked',
    });

  it('passes for a stopped server and an idle runner', () => {
    expect(() => check(false)).not.toThrow();
  });

  it.each(['starting', 'running'] as const)(
    'refuses with 409 SERVER_RUNNING_CONFIG_LOCKED when the stored row is %s although the passed row is stale',
    status => {
      dbInst.db.update(servers).set({ status }).where(eq(servers.id, server.id)).run();

      expect(() => check(false)).toThrow(
        expect.objectContaining({
          statusCode: 409,
          errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
          message: 'locked',
        }),
      );
    },
  );

  it('refuses with 409 TASK_CONCURRENCY_CONFLICT when the runner is busy', () => {
    expect(() => check(true)).toThrow(
      expect.objectContaining({ statusCode: 409, errorCode: 'TASK_CONCURRENCY_CONFLICT' }),
    );
  });

  it('falls back to the passed row when the server row no longer exists', () => {
    dbInst.db.delete(servers).where(eq(servers.id, server.id)).run();

    expect(() => check(false)).not.toThrow();
    expect(() => check(false, { ...server, status: 'running' })).toThrow(
      expect.objectContaining({ errorCode: 'SERVER_RUNNING_CONFIG_LOCKED' }),
    );
  });
});
