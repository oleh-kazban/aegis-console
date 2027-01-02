import { eq } from 'drizzle-orm';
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LOG_RETENTION_DEFAULTS, type UpdateLogRetentionPolicyDto } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, type Server, servers } from '@aegis/database';

import {
  executeLogCleanup,
  LogCleanupInProgressError,
  restoreLogArchive,
  ServerLogCleanupService,
} from './server-log-cleanup';
import { logFolderActivity, resolveLogFolders } from './server-log-folders';
import { getLogRetentionPolicy, upsertLogRetentionPolicy } from './server-log-retention.repo';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const IDLE = { profiles: 'idle', install: 'idle' } as const;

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
      activity: IDLE,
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
      activity: IDLE,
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
      activity: IDLE,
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
        activity: IDLE,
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
      const server = {
        id: serverId,
        status: 'stopped' as const,
        installPath: profilesDir,
        profilePath: 'profiles',
        processStartedAt: null,
      };
      const first = service.run(server, 'manual', now);
      expect(service.isRunning(serverId)).toBe(true);

      await expect(service.run(server, 'manual', now)).rejects.toBeInstanceOf(
        LogCleanupInProgressError,
      );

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
      restoredFolders: ['profiles'],
      errors: [],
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

      const installDir = makeTempDir('dsm-cleanup-record-install-');
      const server = {
        id: 'srv',
        status: 'stopped' as const,
        installPath: installDir,
        profilePath: 'profiles',
        processStartedAt: null,
      };
      await expect(service.run(server, 'manual', now)).resolves.toMatchObject({ errors: [] });
      db.sqlite.exec(`UPDATE server_log_retention_policies SET last_run_summary_json = '{oops'`);
      expect(getLogRetentionPolicy(db.db, 'srv').lastRunSummary).toBeNull();

      // A file where the server's archive directory belongs makes the whole run throw.
      writeFileSync(path.join(archivesRoot, 'srv'), 'not-a-directory');
      writeDatedFile(installDir, 'old.RPT', 'x', new Date(now.getTime() - 10 * MS_PER_DAY));
      await expect(service.run(server, 'manual', now)).rejects.toThrow();
      expect(lastErrors()).toHaveLength(1);
      expect(service.isRunning('srv')).toBe(false);

      // No row to record against, as when the server is deleted mid-run: the run's error wins.
      await expect(service.run({ ...server, id: 'a/b' }, 'manual', now)).rejects.toThrow(
        'Invalid server archive directory segment',
      );
    } finally {
      db.close();
    }
  });
});

describe('two log folders (DSM-00441)', () => {
  const now = new Date('2026-12-17T12:00:00.000Z');
  const old = new Date('2026-12-05T10:00:00.000Z');
  const started = new Date('2026-12-10T00:00:00.000Z');
  const roots: string[] = [];
  let db: DatabaseInstance;
  let installDir: string;
  let archivesRoot: string;
  let service: ServerLogCleanupService;

  function makeDir(): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dsm-two-folders-'));
    roots.push(dir);
    return dir;
  }

  beforeEach(() => {
    db = initDatabase({ dbPath: ':memory:' });
    installDir = makeDir();
    archivesRoot = makeDir();
    mkdirSync(path.join(installDir, 'profiles'));
    service = new ServerLogCleanupService(db.db, archivesRoot);
  });

  afterEach(() => {
    db.close();
    for (const dir of roots.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function addServer(id: string, values: Partial<typeof servers.$inferInsert> = {}): Server {
    return db.db
      .insert(servers)
      .values({
        id,
        name: id,
        installPath: installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        status: 'stopped',
        createdAt: now,
        updatedAt: now,
        ...values,
      })
      .returning()
      .get();
  }

  function write(relative: string, content: string = relative, mtime = old): string {
    const full = path.join(installDir, relative);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
    utimesSync(full, mtime, mtime);
    return full;
  }

  const archivePath = (id: string) => path.join(archivesRoot, id, 'logs-2026-12-05.zip');
  const entries = (id: string) => Object.keys(unzipSync(readFileSync(archivePath(id)))).sort();
  const NAMES = [
    'a.ADM',
    'a.RPT',
    'crash_1.log',
    'error_2026-12-05.log',
    'filesystem.log',
    'info_2026-12-05.log',
    'script_1.log',
    'warning_2026-12-05.log',
  ];
  const archiveOf = (id: string) => ({
    archivePath: archivePath(id),
    archiveFileName: 'logs-2026-12-05.zip',
  });
  const restore = (server: Server) => service.restore(server, archiveOf(server.id));

  it('archives every log type of both folders and removes the sources', async () => {
    const server = addServer('a');
    for (const name of NAMES) {
      write(name);
      write(`profiles/${name}`);
    }
    write('ban.txt');
    write('serverDZ.cfg');
    write('logs/error_2026-12-05.log');

    const summary = await service.run(server, 'manual', now);

    expect(summary).toMatchObject({ errors: [], archivedFiles: 16, archivesCreated: 1 });
    expect(entries('a')).toEqual([...NAMES, ...NAMES.map(name => `install/${name}`)].sort());
    expect(readdirSync(installDir).sort()).toEqual(['ban.txt', 'logs', 'profiles', 'serverDZ.cfg']);
    expect(readdirSync(path.join(installDir, 'profiles'))).toEqual([]);
    expect(existsSync(path.join(installDir, 'logs', 'error_2026-12-05.log'))).toBe(true);
  });

  it.each([
    ['archiving off', { archiveEnabled: false }],
    ['past the archive retention', { archiveRetentionDays: 1 }],
  ])("deletes both folders' logs without archiving with %s", async (_label, rules) => {
    const server = addServer('a');
    upsertLogRetentionPolicy(db.db, 'a', { ...LOG_RETENTION_DEFAULTS, ...rules });
    write('error_2026-12-05.log');
    write('profiles/filesystem.log');

    const summary = await service.run(server, 'manual', now);

    expect(summary).toMatchObject({ errors: [], deletedLogs: 2, archivesCreated: 0 });
    expect(readdirSync(installDir)).toEqual(['profiles']);
    expect(readdirSync(path.join(installDir, 'profiles'))).toEqual([]);
  });

  it('restores same-named files into the folder each came from', async () => {
    const server = addServer('a');
    const names = ['error_2026-12-29_16-57-01.log', 'filesystem.log'];
    for (const name of names) {
      write(name, `root ${name}`);
      write(`profiles/${name}`, `profile ${name}`);
    }
    await service.run(server, 'manual', now);

    const result = await restore(server);

    expect(result).toMatchObject({ restoredFiles: 4, skippedExisting: 0, errors: [] });
    expect([...result.restoredFolders].sort()).toEqual(['install', 'profiles']);
    for (const name of names) {
      expect(readFileSync(path.join(installDir, name), 'utf8')).toBe(`root ${name}`);
      expect(readFileSync(path.join(installDir, 'profiles', name), 'utf8')).toBe(`profile ${name}`);
    }
  });

  function writeZip(id: string, names: string[]): void {
    mkdirSync(path.join(archivesRoot, id), { recursive: true });
    const bytes = new TextEncoder().encode('archived');
    writeFileSync(archivePath(id), zipSync(Object.fromEntries(names.map(n => [n, bytes]))));
  }

  it('ignores every entry path other than a plain name or install/<name>', async () => {
    const server = addServer('a');
    writeZip('a', [
      'install/../up.RPT',
      'install/install/twice.RPT',
      'install/sub/deep.RPT',
      'profiles/named.RPT',
      'Install/cased.RPT',
      'install\\slash.RPT',
      '../../out.RPT',
      'install/serverDZ.cfg',
      'install/ok.RPT',
    ]);

    const result = await restore(server);

    expect(result).toMatchObject({ restoredFiles: 1, errors: [], restoredFolders: ['install'] });
    expect(readdirSync(installDir).sort()).toEqual(['ok.RPT', 'profiles']);
    expect(readdirSync(path.join(installDir, 'profiles'))).toEqual([]);
  });

  it('never overwrites an existing install-folder file', async () => {
    const server = addServer('a');
    writeZip('a', ['install/server_console.log']);
    write('server_console.log', 'live');

    const result = await restore(server);

    expect(result).toMatchObject({ restoredFiles: 0, skippedExisting: 1, restoredFolders: [] });
    expect(readFileSync(path.join(installDir, 'server_console.log'), 'utf8')).toBe('live');
  });

  it.each([
    ['install', 'x.RPT', 'install/y.RPT'],
    ['profiles', 'install/y.RPT', 'x.RPT'],
  ] as const)(
    'fails the entries of an unavailable %s folder, restores the rest and keeps the archive',
    async (folder, good, bad) => {
      const server = addServer('a');
      writeZip('a', [good, bad]);

      const result = await restoreLogArchive({
        ...archiveOf(server.id),
        profilesDir: folder === 'profiles' ? null : path.join(installDir, 'profiles'),
        installDir: folder === 'install' ? null : installDir,
      });

      expect(result.restoredFiles).toBe(1);
      expect(result.errors).toEqual([
        `Failed to restore '${bad}': the ${folder} folder is unavailable.`,
      ]);
      expect(existsSync(archivePath('a'))).toBe(true);
    },
  );

  it('does not create a missing install folder on restore', async () => {
    const gone = path.join(installDir, 'gone');
    const server = addServer('a', { installPath: gone });
    writeZip('a', ['install/y.RPT']);

    const result = await restore(server);

    expect(result.errors).toHaveLength(1);
    expect(existsSync(gone)).toBe(false);
  });

  it.each([
    ['install', 'profiles'],
    ['profiles', 'install'],
  ])('creates no error when only the %s folder holds logs', async (folder, empty) => {
    const server = addServer('a');
    if (empty === 'profiles') {
      rmSync(path.join(installDir, 'profiles'), { recursive: true });
    }
    write(folder === 'install' ? 'a.RPT' : 'profiles/a.RPT');

    const summary = await service.run(server, 'manual', now);

    expect(summary).toMatchObject({ errors: [], archivedFiles: 1 });
  });

  it('reports no work when neither folder holds a log', async () => {
    const summary = await service.run(addServer('a'), 'manual', now);

    expect(summary).toMatchObject({
      errors: [],
      archivedFiles: 0,
      deletedLogs: 0,
      deletedDumps: 0,
      reclaimedBytes: 0,
    });
  });

  it('cleans the install folder and reports an invalid profiles path', async () => {
    const server = addServer('a', { profilePath: '../elsewhere' });
    write('a.RPT');

    const summary = await service.run(server, 'manual', now);

    expect(summary.archivedFiles).toBe(1);
    expect(summary.errors).toHaveLength(1);
  });

  it('reports one error and removes nothing when the install folder is missing', async () => {
    const server = addServer('a', { installPath: path.join(installDir, 'gone') });

    const summary = await service.run(server, 'manual', now);

    expect(summary.errors).toHaveLength(1);
    expect(summary.deletedLogs).toBe(0);
    expect(getLogRetentionPolicy(db.db, 'a').lastRunSummary?.errors).toEqual(summary.errors);
  });

  it('does not hide an unexpected failure while resolving folders', () => {
    const broken = {
      profilePath: 'profiles',
      get installPath(): string {
        throw new Error('unexpected');
      },
    };

    expect(() => resolveLogFolders(broken)).toThrow('unexpected');
  });

  describe('folder activity', () => {
    const activity = (server: Server) =>
      logFolderActivity(db.db, server, resolveLogFolders(server));
    const running = (processStartedAt: Date | null) => ({
      status: 'running' as const,
      processStartedAt,
    });

    it.each(['stopped', 'failed'] as const)('is idle when every writer is %s', status => {
      const me = addServer('me', { status });
      addServer('other', { status });

      expect(activity(me)).toEqual({ profiles: 'idle', install: 'idle' });
    });

    it('takes the earliest start of the running writers of each folder', () => {
      const me = addServer('me', running(now));
      mkdirSync(path.join(installDir, 'second'));
      addServer('other', { profilePath: 'second', ...running(started) });

      expect(activity(me)).toEqual({ profiles: now, install: started });
    });

    it('is unknown when any running writer has no start time', () => {
      const me = addServer('me', running(now));
      addServer('other', running(null));

      expect(activity(me)).toEqual({ profiles: null, install: null });
    });

    it('counts a server whose profiles folder is this install folder', () => {
      const parent = makeDir();
      installDir = path.join(parent, 'child');
      mkdirSync(installDir);
      const me = addServer('me');
      addServer('other', { installPath: parent, profilePath: 'child', ...running(started) });

      expect(activity(me).install).toEqual(started);
    });

    it('still counts the install of a server with an invalid profile path', () => {
      const me = addServer('me');
      addServer('other', { profilePath: '../elsewhere', ...running(started) });
      addServer('away', { installPath: makeDir(), ...running(null) });

      expect(activity(me)).toEqual({ profiles: 'idle', install: started });
    });
  });

  describe('servers sharing an install folder', () => {
    it('handles the root files under the running server and into its archives', async () => {
      addServer('a');
      const b = addServer('b', { profilePath: 'b' });
      write('a.RPT');

      await service.run(b, 'manual', now);

      expect(entries('b')).toEqual(['install/a.RPT']);
      expect(existsSync(path.join(archivesRoot, 'a'))).toBe(false);
    });

    it('archives each file exactly once when both run at the same time', async () => {
      const a = addServer('a');
      const b = addServer('b', { profilePath: 'b' });
      write('a.RPT');
      write('error_2026-12-05.log');

      const results = await Promise.all([
        service.run(a, 'manual', now),
        service.run(b, 'manual', now),
      ]);

      expect(results.map(r => r.errors)).toEqual([[], []]);
      expect(results[0].archivedFiles + results[1].archivedFiles).toBe(2);
    });

    it('still runs the waiting server when the one ahead fails', async () => {
      const a = addServer('a');
      const b = addServer('b', { profilePath: 'b' });
      writeFileSync(path.join(archivesRoot, 'a'), 'not-a-directory');
      write('a.RPT');

      const first = service.run(a, 'manual', now);
      const second = service.run(b, 'manual', now);

      await expect(first).rejects.toThrow();
      await expect(second).resolves.toMatchObject({ errors: [], archivedFiles: 1 });
    });

    it('uses the server row as it is after the wait', async () => {
      const a = addServer('a');
      const b = addServer('b', { profilePath: 'b' });
      write('b/a.RPT');

      const first = service.run(a, 'manual', now);
      const second = service.run(b, 'manual', now);
      db.db.update(servers).set({ status: 'running' }).where(eq(servers.id, 'b')).run();
      await first;

      await expect(second).resolves.toMatchObject({ archivedFiles: 0, skippedActiveFiles: 1 });
    });

    it('changes nothing for a server deleted during the wait', async () => {
      const a = addServer('a');
      const b = addServer('b', { profilePath: 'b' });
      const kept = write('b/a.RPT');

      const first = service.run(a, 'manual', now);
      const second = service.run(b, 'manual', now);
      db.db.delete(servers).where(eq(servers.id, 'b')).run();
      await first;

      await expect(second).resolves.toMatchObject({ archivedFiles: 0, errors: [] });
      expect(existsSync(kept)).toBe(true);
    });

    it('restores into the folders of the row as it is after the wait', async () => {
      const a = addServer('a');
      const b = addServer('b', { profilePath: 'b' });
      writeZip('b', ['x.RPT']);

      const first = service.run(a, 'manual', now);
      const second = restore(b);
      db.db.update(servers).set({ profilePath: 'moved' }).where(eq(servers.id, 'b')).run();
      await first;
      await second;

      expect(existsSync(path.join(installDir, 'moved', 'x.RPT'))).toBe(true);
      expect(existsSync(path.join(installDir, 'b'))).toBe(false);
    });

    it('reports an error for a restore of a server deleted during the wait', async () => {
      const a = addServer('a');
      const b = addServer('b', { profilePath: 'b' });
      writeZip('b', ['x.RPT']);

      const first = service.run(a, 'manual', now);
      const second = restore(b);
      db.db.delete(servers).where(eq(servers.id, 'b')).run();
      await first;

      await expect(second).resolves.toMatchObject({
        restoredFiles: 0,
        errors: ['The server no longer exists.'],
      });
      expect(existsSync(path.join(installDir, 'b'))).toBe(false);
    });
  });
});
