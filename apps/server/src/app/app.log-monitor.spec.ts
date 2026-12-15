import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

import { buildApp } from './app';

describe('log monitor server list (AC-5)', () => {
  let dbi: DatabaseInstance;

  beforeEach(() => {
    dbi = initDatabase({ dbPath: ':memory:' });
  });

  afterEach(() => {
    dbi.close();
  });

  it('keeps polling when a running server has a profile path outside its install folder', async () => {
    const now = new Date();
    dbi.db
      .insert(servers)
      .values({
        id: '55555555-5555-4555-a555-555555555555',
        name: 'Broken',
        installPath: process.cwd(),
        profilePath: '../outside',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        status: 'running',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbi,
      processManager: new FakeProcessManager(),
      skipLifecycleReconcile: true,
    });
    await app.ready();

    await expect(app.logMonitor.tick()).resolves.toBeUndefined();
    expect(app.logMonitor.getAlerts('55555555-5555-4555-a555-555555555555')).toEqual([]);

    await app.close();
  });

  it('logs a failing background poll as a warning instead of crashing', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbi,
      processManager: new FakeProcessManager(),
      skipLifecycleReconcile: true,
    });
    const warn = vi.spyOn(app.log, 'warn');
    const failure = new Error('list failed');
    vi.spyOn(app.serverService, 'list').mockImplementation(() => {
      throw failure;
    });
    await app.ready();

    await vi.advanceTimersByTimeAsync(2_000);

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: failure }),
      expect.any(String),
    );
    vi.useRealTimers();
    await app.close();
  });
});
