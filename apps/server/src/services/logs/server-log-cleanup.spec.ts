import { unzipSync, zipSync } from 'fflate';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { LOG_RETENTION_DEFAULTS, type UpdateLogRetentionPolicyDto } from '@aegis/api-contracts';
import { initDatabase, servers } from '@aegis/database';

import {
  executeLogCleanup,
  LogCleanupInProgressError,
  restoreLogArchive,
  ServerLogCleanupService,
} from './server-log-cleanup';
import { getLogRetentionPolicy } from './server-log-retention.repo';
import { isProfilesDirIdle } from './server-log-shared-profiles';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe('server-log-cleanup (DSM-00384)', () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  function writeDatedFile(dir: string, name: string, content: string | Buffer, mtime: Date): void {
    mkdirSync(dir, { recursive: true });
    const full = path.join(dir, name);
    writeFileSync(full, content);
    utimesSync(full, mtime, mtime);
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const now = new Date('2026-12-17T12:00:00.000Z');
  const policy: UpdateLogRetentionPolicyDto = {
    ...LOG_RETENTION_DEFAULTS,
    enabled: true,
    hotRetentionDays: 7,
    archiveEnabled: true,
    archiveRetentionDays: 30,
    maxArchiveBytes: null,
    maxCrashDumps: 1,
  };

  it('archives expired logs into valid daily .zip bundles, unlinks sources, keeps fresh logs, and prunes excess .mdmp dumps', async () => {
    const profilesDir = makeTempDir('dsm-cleanup-profiles-');
    const archivesRoot = makeTempDir('dsm-cleanup-archives-');
    const serverId = 'srv-1';

    const day1 = new Date('2026-12-05T10:00:00.000Z');
    const day2 = new Date('2026-12-06T15:00:00.000Z');
    const recent = new Date('2026-12-16T10:00:00.000Z');

    writeDatedFile(profilesDir, 'server_1.RPT', 'RPT line\n'.repeat(500), day1);
    writeDatedFile(profilesDir, 'server_1.ADM', 'ADM line\n'.repeat(400), day1);
    writeDatedFile(profilesDir, 'script_2.log', 'SCRIPT line\n'.repeat(300), day2);
    writeDatedFile(profilesDir, 'fresh.RPT', 'keep me', recent);
    writeDatedFile(profilesDir, 'dump_new.mdmp', Buffer.alloc(1024), recent);
    writeDatedFile(profilesDir, 'dump_old.mdmp', Buffer.alloc(2048), day1);

    const summary = await executeLogCleanup({
      server: { id: serverId, status: 'stopped' },
      profilesDir,
      logArchivesRoot: archivesRoot,
      policy,
      trigger: 'manual',
      now,
    });

    expect(summary.errors).toEqual([]);
    expect(summary.archivesCreated).toBe(2);
    expect(summary.archivedFiles).toBe(3);
    expect(summary.deletedLogs).toBe(3);
    expect(summary.deletedDumps).toBe(1);
    expect(summary.reclaimedBytes).toBeGreaterThan(2048);

    // Sources archived & old dump are gone; fresh log and newest dump remain.
    expect(readdirSync(profilesDir).sort()).toEqual(['dump_new.mdmp', 'fresh.RPT']);

    const serverArchiveDir = path.join(archivesRoot, serverId);
    expect(readdirSync(serverArchiveDir).sort()).toEqual([
      'logs-2026-12-05.zip',
      'logs-2026-12-06.zip',
    ]);

    // Verify zip integrity and contents using fflate.unzipSync.
    const day1Zip = unzipSync(
      new Uint8Array(readFileSync(path.join(serverArchiveDir, 'logs-2026-12-05.zip'))),
    );
    expect(Object.keys(day1Zip).sort()).toEqual(['server_1.ADM', 'server_1.RPT']);
    expect(Buffer.from(day1Zip['server_1.RPT']).toString('utf8')).toBe('RPT line\n'.repeat(500));
  });

  it('allocates a non-colliding suffix when a daily archive already exists for that date', async () => {
    const profilesDir = makeTempDir('dsm-cleanup-collide-profiles-');
    const archivesRoot = makeTempDir('dsm-cleanup-collide-archives-');
    const serverId = 'srv-1';
    const day1 = new Date('2026-12-05T10:00:00.000Z');

    const serverArchiveDir = path.join(archivesRoot, serverId);
    mkdirSync(serverArchiveDir, { recursive: true });
    writeFileSync(path.join(serverArchiveDir, 'logs-2026-12-05.zip'), Buffer.from('existing'));
    writeDatedFile(profilesDir, 'extra.RPT', 'more logs\n'.repeat(50), day1);

    const summary = await executeLogCleanup({
      server: { id: serverId, status: 'stopped' },
      profilesDir,
      logArchivesRoot: archivesRoot,
      policy,
      trigger: 'manual',
      now,
    });

    expect(summary.errors).toEqual([]);
    expect(summary.archivesCreated).toBe(1);
    expect(readdirSync(serverArchiveDir).sort()).toEqual([
      'logs-2026-12-05-1.zip',
      'logs-2026-12-05.zip',
    ]);
    // Existing archive was not overwritten.
    expect(readFileSync(path.join(serverArchiveDir, 'logs-2026-12-05.zip'), 'utf8')).toBe(
      'existing',
    );
  });

  it('evicts expired archives by age and oldest-first maxArchiveBytes', async () => {
    const profilesDir = makeTempDir('dsm-cleanup-evict-profiles-');
    const archivesRoot = makeTempDir('dsm-cleanup-evict-archives-');
    const serverId = 'srv-1';
    const serverArchiveDir = path.join(archivesRoot, serverId);
    mkdirSync(serverArchiveDir, { recursive: true });

    // Expired by age (>30d)
    writeFileSync(path.join(serverArchiveDir, 'logs-2026-10-01.zip'), Buffer.alloc(1024));
    // Two recent archives of 8 MiB each; cap is 10 MiB -> oldest recent archive must be evicted.
    writeFileSync(
      path.join(serverArchiveDir, 'logs-2026-12-10.zip'),
      Buffer.alloc(8 * 1024 * 1024),
    );
    writeFileSync(
      path.join(serverArchiveDir, 'logs-2026-12-15.zip'),
      Buffer.alloc(8 * 1024 * 1024),
    );

    const summary = await executeLogCleanup({
      server: { id: serverId, status: 'stopped' },
      profilesDir,
      logArchivesRoot: archivesRoot,
      policy: { ...policy, maxArchiveBytes: 10 * 1024 * 1024 },
      trigger: 'manual',
      now,
    });

    expect(summary.errors).toEqual([]);
    expect(summary.deletedArchives).toBe(2);
    expect(readdirSync(serverArchiveDir)).toEqual(['logs-2026-12-15.zip']);
  });

  it('never unlinks source logs if archive directory creation or zip write fails', async () => {
    const profilesDir = makeTempDir('dsm-cleanup-fail-profiles-');
    const blockedRoot = makeTempDir('dsm-cleanup-fail-root-');
    const serverId = 'srv-1';
    // Place a regular file where the server archive directory would be created so mkdir fails.
    writeFileSync(path.join(blockedRoot, serverId), 'not-a-directory');
    writeDatedFile(
      profilesDir,
      'precious.RPT',
      'must survive',
      new Date(now.getTime() - 10 * MS_PER_DAY),
    );

    await expect(
      executeLogCleanup({
        server: { id: serverId, status: 'stopped' },
        profilesDir,
        logArchivesRoot: blockedRoot,
        policy,
        trigger: 'manual',
        now,
      }),
    ).rejects.toThrow();

    expect(existsSync(path.join(profilesDir, 'precious.RPT'))).toBe(true);
  });

  it('enforces per-server concurrency lock and persists lastRunSummary', async () => {
    const profilesDir = makeTempDir('dsm-cleanup-lock-profiles-');
    const archivesRoot = makeTempDir('dsm-cleanup-lock-archives-');
    const db = initDatabase({ dbPath: ':memory:' });
    try {
      const serverId = 'srv-lock';
      db.db
        .insert(servers)
        .values({
          id: serverId,
          name: 'Lock Test',
          installPath: profilesDir,
          profilePath: 'profiles',
          missionPath: 'mpmissions/dayzOffline.chernarusplus',
          status: 'stopped',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      writeDatedFile(
        profilesDir,
        'old.RPT',
        'x'.repeat(200_000),
        new Date(now.getTime() - 10 * MS_PER_DAY),
      );

      const service = new ServerLogCleanupService(db.db, archivesRoot);
      const first = service.run({ id: serverId, status: 'stopped' }, profilesDir, 'manual', now);
      expect(service.isRunning(serverId)).toBe(true);

      await expect(
        service.run({ id: serverId, status: 'stopped' }, profilesDir, 'manual', now),
      ).rejects.toBeInstanceOf(LogCleanupInProgressError);

      const summary = await first;
      expect(summary.archivedFiles).toBe(1);
      expect(service.isRunning(serverId)).toBe(false);
    } finally {
      db.close();
    }
  });

  it('restores allowlisted logs from an archive without overwriting existing files or extracting zip-slip entries', async () => {
    const profilesDir = makeTempDir('dsm-restore-profiles-');
    const archivesDir = makeTempDir('dsm-restore-archives-');
    const archivePath = path.join(archivesDir, 'logs-2026-12-09.zip');

    // Craft a zip with valid DayZ logs + a zip-slip attempt + a non-log config file.
    const zipBytes = zipSync({
      'DayZServer_x64_2026-12-09.ADM': new TextEncoder().encode('raid event\n'),
      'DayZServer_x64_2026-12-09.RPT': new TextEncoder().encode('rpt event\n'),
      '../escaped.RPT': new TextEncoder().encode('evil'),
      'serverDZ.cfg': new TextEncoder().encode('should not be extracted'),
    });
    writeFileSync(archivePath, zipBytes);

    // Pre-create one file so we verify no-overwrite (skippedExisting=1).
    writeFileSync(path.join(profilesDir, 'DayZServer_x64_2026-12-09.RPT'), 'existing content');

    const result = await restoreLogArchive({
      archivePath,
      archiveFileName: 'logs-2026-12-09.zip',
      profilesDir,
    });

    expect(result).toEqual({
      fileName: 'logs-2026-12-09.zip',
      restoredFiles: 1,
      skippedExisting: 1,
      restoredBytes: 'raid event\n'.length,
    });
    expect(readdirSync(profilesDir).sort()).toEqual([
      'DayZServer_x64_2026-12-09.ADM',
      'DayZServer_x64_2026-12-09.RPT',
    ]);
    expect(readFileSync(path.join(profilesDir, 'DayZServer_x64_2026-12-09.ADM'), 'utf8')).toBe(
      'raid event\n',
    );
    // Existing file was not overwritten.
    expect(readFileSync(path.join(profilesDir, 'DayZServer_x64_2026-12-09.RPT'), 'utf8')).toBe(
      'existing content',
    );
    // Archive remains intact on disk.
    expect(existsSync(archivePath)).toBe(true);
  });

  it('records a run that fails as a whole, and unreadable stored summaries read as none', async () => {
    const archivesRoot = makeTempDir('dsm-cleanup-record-');
    const db = initDatabase({ dbPath: ':memory:' });
    try {
      db.db
        .insert(servers)
        .values({
          id: 'srv',
          name: 'Record',
          installPath: archivesRoot,
          profilePath: 'profiles',
          missionPath: 'mpmissions/dayzOffline.chernarusplus',
          status: 'stopped',
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const service = new ServerLogCleanupService(db.db, archivesRoot);
      const lastErrors = () => getLogRetentionPolicy(db.db, 'srv').lastRunSummary?.errors;

      service.recordFailure('srv', 'on_stop', 'plain text');
      expect(lastErrors()).toEqual(['plain text']);

      await expect(
        service.run({ id: 'srv', status: 'stopped' }, null, 'manual', now),
      ).resolves.toMatchObject({ errors: [] });
      db.sqlite.exec(`UPDATE server_log_retention_policies SET last_run_summary_json = '{oops'`);
      expect(getLogRetentionPolicy(db.db, 'srv').lastRunSummary).toBeNull();

      // A file where the server's archive directory belongs makes the whole run throw.
      writeFileSync(path.join(archivesRoot, 'srv'), 'not-a-directory');
      const profilesDir = makeTempDir('dsm-cleanup-record-profiles-');
      writeDatedFile(profilesDir, 'old.RPT', 'x', new Date(now.getTime() - 10 * MS_PER_DAY));
      await expect(
        service.run({ id: 'srv', status: 'stopped' }, profilesDir, 'manual', now),
      ).rejects.toThrow();
      expect(lastErrors()).toHaveLength(1);
      expect(service.isRunning('srv')).toBe(false);

      // No row to record against, as when the server is deleted mid-run: the run's error wins.
      await expect(
        service.run({ id: 'a/b', status: 'stopped' }, null, 'manual', now),
      ).rejects.toThrow('Invalid server archive directory segment');
    } finally {
      db.close();
    }
  });

  it('treats a shared profiles folder as busy only when another record using it is not stopped', () => {
    const installDir = makeTempDir('dsm-cleanup-shared-');
    const profilesDir = path.join(installDir, 'profiles');
    mkdirSync(profilesDir);
    mkdirSync(path.join(installDir, 'other'));
    const db = initDatabase({ dbPath: ':memory:' });
    try {
      const insert = (id: string, profilePath: string, status: 'stopped' | 'running') =>
        db.db
          .insert(servers)
          .values({
            id,
            name: id,
            installPath: installDir,
            profilePath,
            missionPath: 'mpmissions/dayzOffline.chernarusplus',
            status,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      const idle = () => isProfilesDirIdle(db.db, { id: 'me', status: 'stopped' }, profilesDir);
      insert('me', 'profiles', 'stopped');
      insert('elsewhere', 'other', 'running');
      insert('broken', '../../outside', 'running');
      expect(idle()).toBe(true);

      insert('sharing', 'profiles', 'running');
      expect(idle()).toBe(false);
    } finally {
      db.close();
    }
  });
});
