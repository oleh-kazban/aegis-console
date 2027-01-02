import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LOG_RETENTION_DEFAULTS } from '@aegis/api-contracts';
import { initDatabase, servers } from '@aegis/database';

import { LogCleanupInProgressError, ServerLogCleanupService } from './server-log-cleanup';
import {
  LOG_CLEANUP_CHECK_INTERVAL_MS,
  ServerLogCleanupScheduler,
} from './server-log-cleanup-scheduler';
import { getLogRetentionPolicy, upsertLogRetentionPolicy } from './server-log-retention.repo';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe('ServerLogCleanupScheduler (DSM-00386)', () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  function setupServer(status: 'stopped' | 'running' = 'stopped') {
    const installDir = makeTempDir('dsm-sched-install-');
    const profilesDir = path.join(installDir, 'profiles');
    const archivesRoot = makeTempDir('dsm-sched-archives-');
    mkdirSync(profilesDir, { recursive: true });
    const db = initDatabase({ dbPath: ':memory:' });
    const serverId = 'srv-sched-1';
    const now = new Date('2026-12-17T12:00:00.000Z');
    db.db
      .insert(servers)
      .values({
        id: serverId,
        name: 'Sched Server',
        installPath: installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        status,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return { db, serverId, installDir, profilesDir, archivesRoot, now };
  }

  function writeOldLog(profilesDir: string, name: string, now: Date, ageDays: number): void {
    const filePath = path.join(profilesDir, name);
    writeFileSync(filePath, 'log content\n'.repeat(20));
    const mtime = new Date(now.getTime() - ageDays * MS_PER_DAY);
    utimesSync(filePath, mtime, mtime);
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs cleanup on server stop only when enabled and runOnStop are true', async () => {
    const { db, serverId, profilesDir, archivesRoot, now } = setupServer('stopped');
    try {
      writeOldLog(profilesDir, 'old.RPT', now, 10);
      const cleanup = new ServerLogCleanupService(db.db, archivesRoot);
      const scheduler = new ServerLogCleanupScheduler({
        db: db.db,
        cleanup,
        clock: () => now.getTime(),
      });

      // Default policy has enabled=false -> no-op.
      await scheduler.handleServerStopped(serverId);
      expect(readdirSync(profilesDir)).toEqual(['old.RPT']);

      // Enable policy with runOnStop=true -> archives and unlinks old.RPT.
      upsertLogRetentionPolicy(db.db, serverId, {
        ...LOG_RETENTION_DEFAULTS,
        enabled: true,
        runOnStop: true,
      });
      await scheduler.handleServerStopped(serverId);

      expect(readdirSync(profilesDir)).toEqual([]);
      const policy = getLogRetentionPolicy(db.db, serverId);
      expect(policy.lastRunSummary?.trigger).toBe('on_stop');
      expect(policy.lastRunSummary?.archivedFiles).toBe(1);
    } finally {
      db.close();
    }
  });

  it('runs daily sweep once per 24h cadence and protects active logs on running servers', async () => {
    const { db, serverId, profilesDir, archivesRoot, now } = setupServer('running');
    try {
      // Without a known start time a busy folder keeps everything.
      db.db.update(servers).set({ processStartedAt: now }).run();
      let currentMs = now.getTime();
      writeOldLog(profilesDir, 'newest-still-open.RPT', now, 9);
      writeOldLog(profilesDir, 'older-closed.RPT', now, 10);

      upsertLogRetentionPolicy(db.db, serverId, {
        ...LOG_RETENTION_DEFAULTS,
        enabled: true,
        dailySweepEnabled: true,
      });

      const cleanup = new ServerLogCleanupService(db.db, archivesRoot);
      const runSpy = vi.spyOn(cleanup, 'run');
      const scheduler = new ServerLogCleanupScheduler({
        db: db.db,
        cleanup,
        clock: () => currentMs,
      });

      await scheduler.runDailySweep();
      expect(runSpy).toHaveBeenCalledTimes(1);
      // Running server protects newest-still-open.RPT while archiving older-closed.RPT.
      expect(readdirSync(profilesDir)).toEqual(['newest-still-open.RPT']);

      // Calling again 1 hour later is skipped by the 24h cadence gate.
      currentMs += 60 * 60 * 1000;
      await scheduler.runDailySweep();
      expect(runSpy).toHaveBeenCalledTimes(1);

      // Calling after 24 hours runs again.
      currentMs += 24 * 60 * 60 * 1000;
      await scheduler.runDailySweep();
      expect(runSpy).toHaveBeenCalledTimes(2);

      // Start & close timer cleanly.
      scheduler.start();
      scheduler.close();
    } finally {
      db.close();
    }
  });

  const SUMMARY = {
    trigger: 'on_stop' as const,
    completedAt: '2026-12-17T12:00:00.000Z',
    archivedFiles: 0,
    archivesCreated: 0,
    deletedLogs: 0,
    deletedDumps: 0,
    deletedArchives: 0,
    reclaimedBytes: 0,
    skippedActiveFiles: 0,
    errors: [] as string[],
  };

  function setupScheduler() {
    const context = setupServer('stopped');
    upsertLogRetentionPolicy(context.db.db, context.serverId, {
      ...LOG_RETENTION_DEFAULTS,
      enabled: true,
      runOnStop: true,
      dailySweepEnabled: true,
    });
    const cleanup = new ServerLogCleanupService(context.db.db, context.archivesRoot);
    const logger = { info: vi.fn(), warn: vi.fn() };
    const scheduler = new ServerLogCleanupScheduler({
      db: context.db.db,
      cleanup,
      logger,
      clock: () => context.now.getTime(),
    });
    return { ...context, cleanup, logger, scheduler };
  }

  const triggers = [
    ['stop', (s: ServerLogCleanupScheduler, id: string) => s.handleServerStopped(id)],
    ['sweep', (s: ServerLogCleanupScheduler) => s.runDailySweep()],
  ] as const;

  it.each(triggers)('warns about errors of a %s run', async (_label, trigger) => {
    const { db, serverId, cleanup, logger, scheduler } = setupScheduler();
    try {
      vi.spyOn(cleanup, 'run').mockResolvedValue({ ...SUMMARY, errors: ['locked'] });
      await trigger(scheduler, serverId);
      expect(logger.warn).toHaveBeenCalledWith(
        { serverId, errors: ['locked'] },
        expect.stringContaining('completed with errors'),
      );
    } finally {
      db.close();
    }
  });

  it.each(triggers)('logs a failed %s run without throwing', async (_label, trigger) => {
    const { db, serverId, cleanup, logger, scheduler } = setupScheduler();
    try {
      const err = new Error('disk full');
      vi.spyOn(cleanup, 'run').mockRejectedValue(err);
      await expect(trigger(scheduler, serverId)).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledWith(
        { serverId, err },
        expect.stringContaining('failed'),
      );
    } finally {
      db.close();
    }
  });

  it.each(triggers)(
    'stays quiet when a run is already in progress at %s',
    async (_label, trigger) => {
      const { db, serverId, cleanup, logger, scheduler } = setupScheduler();
      try {
        const runSpy = vi
          .spyOn(cleanup, 'run')
          .mockRejectedValue(new LogCleanupInProgressError(serverId));
        await trigger(scheduler, serverId);

        vi.spyOn(cleanup, 'isRunning').mockReturnValue(true);
        await trigger(scheduler, serverId);

        expect(runSpy).toHaveBeenCalledTimes(1);
        expect(logger.warn).not.toHaveBeenCalled();
      } finally {
        db.close();
      }
    },
  );

  it.each(triggers)(
    'records a profiles path failure for the card at %s',
    async (_label, trigger) => {
      const { db, serverId, scheduler } = setupScheduler();
      try {
        db.db.update(servers).set({ profilePath: '../outside' }).run();
        await trigger(scheduler, serverId);
        expect(getLogRetentionPolicy(db.db, serverId).lastRunSummary?.errors).toHaveLength(1);
      } finally {
        db.close();
      }
    },
  );

  it.each(triggers)(
    'cleans the install folder when profiles/ does not exist at %s',
    async (_label, trigger) => {
      const { db, serverId, installDir, profilesDir, now, scheduler } = setupScheduler();
      try {
        rmSync(profilesDir, { recursive: true });
        writeOldLog(installDir, 'error_2026-12-01.log', now, 10);

        await trigger(scheduler, serverId);

        expect(readdirSync(installDir)).toEqual([]);
        expect(getLogRetentionPolicy(db.db, serverId).lastRunSummary).toMatchObject({
          archivedFiles: 1,
          errors: [],
        });
      } finally {
        db.close();
      }
    },
  );

  it('ignores an unknown server and a sweep that is already running', async () => {
    const { db, cleanup, scheduler } = setupScheduler();
    try {
      const runSpy = vi.spyOn(cleanup, 'run').mockResolvedValue(SUMMARY);
      await scheduler.handleServerStopped('nope');
      expect(runSpy).not.toHaveBeenCalled();

      await Promise.all([scheduler.runDailySweep(), scheduler.runDailySweep()]);
      expect(runSpy).toHaveBeenCalledTimes(1);
    } finally {
      db.close();
    }
  });

  it('sweeps on a single timer, logs a failed sweep and stops on close', async () => {
    const { db, logger, scheduler } = setupScheduler();
    vi.useFakeTimers();
    try {
      const err = new Error('database is closed');
      const sweep = vi.spyOn(scheduler, 'runDailySweep').mockRejectedValue(err);
      scheduler.start();
      scheduler.start();

      await vi.advanceTimersByTimeAsync(LOG_CLEANUP_CHECK_INTERVAL_MS);
      expect(sweep).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith({ err }, 'Daily log cleanup sweep failed');

      scheduler.close();
      await vi.advanceTimersByTimeAsync(LOG_CLEANUP_CHECK_INTERVAL_MS);
      expect(sweep).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });
});
