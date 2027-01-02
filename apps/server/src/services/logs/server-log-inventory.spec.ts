import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { LOG_RETENTION_DEFAULTS, type UpdateLogRetentionPolicyDto } from '@aegis/api-contracts';

import {
  ACTIVE_LOG_SAFETY_WINDOW_MS,
  buildServerLogStorage,
  classifyProfileLogFile,
  type DiscoveredArchiveFile,
  type DiscoveredLogFile,
  ESTIMATED_ZIP_SAVINGS_RATIO,
  planLogCleanup,
  resolveServerArchiveDir,
  scanLogFolders,
  scanServerLogArchives,
  scanServerLogFiles,
} from './server-log-inventory';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const IDLE = { profiles: 'idle', install: 'idle' } as const;

describe('server-log-inventory (DSM-00383)', () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('classifyProfileLogFile & resolveServerArchiveDir', () => {
    it('classifies native DayZ log families and crash dumps case-insensitively', () => {
      expect(classifyProfileLogFile('DayZServer_x64_2026-12-16_10-00-00.RPT')).toBe('rpt');
      expect(classifyProfileLogFile('server.rpt')).toBe('rpt');
      expect(classifyProfileLogFile('DayZServer_x64_2026-12-16.ADM')).toBe('adm');
      expect(classifyProfileLogFile('script_2026-12-16_10-00-00.log')).toBe('script');
      expect(classifyProfileLogFile('crash_2026-12-16_10-00-00.log')).toBe('crash');
      expect(classifyProfileLogFile('DayZServer_x64_2026-12-16.mdmp')).toBe('dump');
      expect(classifyProfileLogFile('CRASH.MDMP')).toBe('dump');
    });

    it('ignores unrelated files, traversal names, and Windows device names', () => {
      expect(classifyProfileLogFile('settings.json')).toBeNull();
      expect(classifyProfileLogFile('types.xml')).toBeNull();
      expect(classifyProfileLogFile('custom.log')).toBeNull();
      expect(classifyProfileLogFile('../escape.rpt')).toBeNull();
      expect(classifyProfileLogFile('sub/file.rpt')).toBeNull();
      expect(classifyProfileLogFile('CON.rpt')).toBeNull();
      expect(classifyProfileLogFile('nul.mdmp')).toBeNull();
    });

    it('rejects traversal segments in resolveServerArchiveDir', () => {
      expect(resolveServerArchiveDir('/data/archives/logs', 'srv-1')).toBe(
        path.join('/data/archives/logs', 'srv-1'),
      );
      expect(() => resolveServerArchiveDir('/data/archives/logs', '..')).toThrow();
      expect(() => resolveServerArchiveDir('/data/archives/logs', 'a/b')).toThrow();
      expect(() => resolveServerArchiveDir('/data/archives/logs', 'a\\b')).toThrow();
      expect(() => resolveServerArchiveDir('/data/archives/logs', '')).toThrow();
    });
  });

  describe('filesystem scanning and safety guards', () => {
    it('scans only flat allowlisted files in profiles/, skips nested mod folders and non-logs', async () => {
      const profilesDir = makeTempDir('dsm-log-inv-profiles-');
      const archiveDir = makeTempDir('dsm-log-inv-archives-');

      writeFileSync(path.join(profilesDir, 'server_old.RPT'), 'a'.repeat(100));
      writeFileSync(path.join(profilesDir, 'server.ADM'), 'b'.repeat(50));
      writeFileSync(path.join(profilesDir, 'script_1.log'), 'c'.repeat(25));
      writeFileSync(path.join(profilesDir, 'crash_1.log'), 'd'.repeat(10));
      writeFileSync(path.join(profilesDir, 'crash_1.mdmp'), Buffer.alloc(500));
      // Must be ignored: unrelated config + nested mod log directory
      writeFileSync(path.join(profilesDir, 'ExpansionSettings.json'), '{}');
      const modLogsDir = path.join(profilesDir, 'ExpansionMod', 'Logs');
      mkdirSync(modLogsDir, { recursive: true });
      writeFileSync(path.join(modLogsDir, 'expansion.log'), 'ignored');

      // Archives: only strict logs-YYYY-MM-DD(-N)?.zip count
      writeFileSync(path.join(archiveDir, 'logs-2026-12-15.zip'), Buffer.alloc(300));
      writeFileSync(path.join(archiveDir, 'logs-2026-12-16-1.zip'), Buffer.alloc(400));
      writeFileSync(path.join(archiveDir, 'logs-2026-12-16.zip.tmp'), Buffer.alloc(999));
      writeFileSync(path.join(archiveDir, 'notes.txt'), 'ignored');

      const storage = await buildServerLogStorage(
        { profilesDir, installDir: null },
        archiveDir,
        new Date('2026-12-17T00:00:00.000Z'),
      );

      expect(storage.categories).toEqual({
        rpt: { fileCount: 1, totalBytes: 100 },
        adm: { fileCount: 1, totalBytes: 50 },
        script: { fileCount: 1, totalBytes: 25 },
        crash: { fileCount: 1, totalBytes: 10 },
        error: { fileCount: 0, totalBytes: 0 },
        warning: { fileCount: 0, totalBytes: 0 },
        info: { fileCount: 0, totalBytes: 0 },
        console: { fileCount: 0, totalBytes: 0 },
        dump: { fileCount: 1, totalBytes: 500 },
      });
      expect(storage.hot).toEqual({ fileCount: 5, totalBytes: 685 });
      expect(storage.archives).toEqual({ fileCount: 2, totalBytes: 700 });
      expect(storage.totalBytes).toBe(1385);

      const archives = await scanServerLogArchives(archiveDir);
      expect(archives.map(a => a.fileName)).toEqual([
        'logs-2026-12-16-1.zip',
        'logs-2026-12-15.zip',
      ]);
    });

    it('skips symlinks inside profiles/ when symlinks are supported', async () => {
      const profilesDir = makeTempDir('dsm-log-inv-sym-');
      const outsideDir = makeTempDir('dsm-log-inv-out-');
      const outsideFile = path.join(outsideDir, 'secret.RPT');
      writeFileSync(outsideFile, 'do not touch');
      writeFileSync(path.join(profilesDir, 'real.RPT'), 'ok');

      let symlinkCreated = false;
      try {
        symlinkSync(outsideFile, path.join(profilesDir, 'linked.RPT'));
        symlinkCreated = true;
      } catch {
        // Windows without Developer Mode / SeCreateSymbolicLinkPrivilege cannot create file symlinks.
      }

      const files = await scanServerLogFiles(profilesDir);
      expect(files.map(f => f.name)).toEqual(['real.RPT']);
      if (symlinkCreated) {
        expect(files.some(f => f.name === 'linked.RPT')).toBe(false);
      }
    });

    it('returns empty results gracefully when profilesDir or archiveDir does not exist', async () => {
      const storage = await buildServerLogStorage(
        { profilesDir: null, installDir: null },
        path.join(os.tmpdir(), 'does-not-exist-x'),
      );
      expect(storage.hot).toEqual({ fileCount: 0, totalBytes: 0 });
      expect(storage.archives).toEqual({ fileCount: 0, totalBytes: 0 });
      expect(storage.totalBytes).toBe(0);
    });

    it('sorts discovered log files newest-first by mtime', async () => {
      const profilesDir = makeTempDir('dsm-log-inv-sort-');
      const older = path.join(profilesDir, 'a.RPT');
      const newer = path.join(profilesDir, 'b.RPT');
      writeFileSync(older, 'old');
      writeFileSync(newer, 'new');
      utimesSync(older, new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'));
      utimesSync(newer, new Date('2026-12-10T00:00:00Z'), new Date('2026-12-10T00:00:00Z'));

      const files = await scanServerLogFiles(profilesDir);
      expect(files.map(f => f.name)).toEqual(['b.RPT', 'a.RPT']);
    });
  });

  describe('planLogCleanup', () => {
    const now = new Date('2026-12-17T12:00:00.000Z');
    const makeLog = (
      category: DiscoveredLogFile['category'],
      name: string,
      ageMs: number,
      size: number,
    ): DiscoveredLogFile => ({
      category,
      name,
      path: `/profiles/${name}`,
      size,
      modifiedAt: new Date(now.getTime() - ageMs),
    });

    const makeArchive = (
      fileName: string,
      date: string,
      sizeBytes: number,
    ): DiscoveredArchiveFile => ({
      fileName,
      date,
      sizeBytes,
      createdAt: `${date}T23:00:00.000Z`,
      createdAtDate: new Date(`${date}T23:00:00.000Z`),
      path: `/archives/${fileName}`,
    });

    const basePolicy: UpdateLogRetentionPolicyDto = {
      ...LOG_RETENTION_DEFAULTS,
      enabled: true,
      hotRetentionDays: 7,
      archiveEnabled: true,
      archiveRetentionDays: 30,
      maxArchiveBytes: 50 * 1024 * 1024,
      maxCrashDumps: 2,
    };

    it('plans archiving, dump count pruning, and archive age + size eviction when stopped', () => {
      const logs: DiscoveredLogFile[] = [
        makeLog('rpt', 'new.RPT', 1 * MS_PER_DAY, 1000),
        makeLog('rpt', 'old1.RPT', 8 * MS_PER_DAY, 10_000),
        makeLog('adm', 'old2.ADM', 10 * MS_PER_DAY, 20_000),
        makeLog('dump', 'd1.mdmp', 1 * MS_PER_DAY, 100_000),
        makeLog('dump', 'd2.mdmp', 2 * MS_PER_DAY, 100_000),
        makeLog('dump', 'd3.mdmp', 3 * MS_PER_DAY, 150_000),
      ];
      const archives: DiscoveredArchiveFile[] = [
        makeArchive('logs-2026-12-10.zip', '2026-12-10', 30 * 1024 * 1024),
        makeArchive('logs-2026-12-05.zip', '2026-12-05', 30 * 1024 * 1024),
        makeArchive('logs-2026-11-01.zip', '2026-11-01', 10 * 1024 * 1024),
      ];

      const plan = planLogCleanup({
        logs,
        archives,
        policy: basePolicy,
        activity: IDLE,
        now,
      });

      expect(plan.logsToArchive.map(f => f.name)).toEqual(['old1.RPT', 'old2.ADM']);
      expect(plan.logsToDelete).toEqual([]);
      expect(plan.dumpsToDelete.map(f => f.name)).toEqual(['d3.mdmp']);
      // 2026-11-01 evicted by age (>30d); 2026-12-05 evicted by 50 MiB cap (30 + 30 > 50).
      expect(plan.archivesToDelete.map(a => a.fileName)).toEqual([
        'logs-2026-11-01.zip',
        'logs-2026-12-05.zip',
      ]);
      expect(plan.preview.skippedActiveFiles).toBe(0);
      expect(plan.preview.estimatedReclaimableBytes).toBe(
        Math.round(30_000 * ESTIMATED_ZIP_SAVINGS_RATIO) +
          150_000 +
          10 * 1024 * 1024 +
          30 * 1024 * 1024,
      );
    });

    it('deletes expired text logs directly when archiveEnabled is false', () => {
      const logs: DiscoveredLogFile[] = [makeLog('rpt', 'old.RPT', 9 * MS_PER_DAY, 5000)];
      const plan = planLogCleanup({
        logs,
        archives: [],
        policy: { ...basePolicy, archiveEnabled: false },
        activity: IDLE,
        now,
      });

      expect(plan.logsToArchive).toEqual([]);
      expect(plan.logsToDelete.map(f => f.name)).toEqual(['old.RPT']);
      expect(plan.preview.estimatedReclaimableBytes).toBe(5000);
    });

    it('protects newest file per text family and files inside 10-minute window while server is running', () => {
      const logs: DiscoveredLogFile[] = [
        // Server has been up 9 days straight: only 1 RPT exists, older than 7d, but it is the newest RPT!
        makeLog('rpt', 'still-open.RPT', 9 * MS_PER_DAY, 4000),
        // An older RPT is safe to archive even while running.
        makeLog('rpt', 'previous.RPT', 10 * MS_PER_DAY, 6000),
        // Crash dump written 2 minutes ago (exceeds maxCrashDumps=0) must be skipped by 10m window.
        makeLog('dump', 'fresh.mdmp', ACTIVE_LOG_SAFETY_WINDOW_MS / 5, 50_000),
      ];

      const plan = planLogCleanup({
        logs,
        archives: [],
        policy: { ...basePolicy, maxCrashDumps: 0 },
        activity: { profiles: new Date(now.getTime()), install: 'idle' },
        now,
      });

      expect(plan.logsToArchive.map(f => f.name)).toEqual(['previous.RPT']);
      expect(plan.dumpsToDelete).toEqual([]);
      expect(plan.preview.skippedActiveFiles).toBe(2);
    });
  });
});

describe('log types and folders (DSM-00441)', () => {
  const now = new Date('2026-12-17T12:00:00.000Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const policy: UpdateLogRetentionPolicyDto = {
    ...LOG_RETENTION_DEFAULTS,
    hotRetentionDays: 7,
    archiveEnabled: true,
    archiveRetentionDays: 30,
    maxArchiveBytes: null,
    maxCrashDumps: 5,
  };
  const roots: string[] = [];

  afterEach(() => {
    for (const dir of roots.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeFolders() {
    const installDir = mkdtempSync(path.join(os.tmpdir(), 'dsm-log-types-'));
    roots.push(installDir);
    const profilesDir = path.join(installDir, 'profiles');
    mkdirSync(profilesDir);
    return { installDir, profilesDir };
  }

  function log(
    name: string,
    ageMs: number,
    extra: Partial<DiscoveredLogFile> = {},
  ): DiscoveredLogFile {
    const category = classifyProfileLogFile(name);
    if (!category) {
      throw new Error(`not a log name: ${name}`);
    }
    return { category, name, path: name, size: 10, modifiedAt: ago(ageMs), ...extra };
  }

  const plan = (
    logs: DiscoveredLogFile[],
    activity: Parameters<typeof planLogCleanup>[0]['activity'],
    rules: Partial<UpdateLogRetentionPolicyDto> = {},
  ) => planLogCleanup({ logs, archives: [], policy: { ...policy, ...rules }, activity, now });
  const names = (files: DiscoveredLogFile[]) => files.map(f => f.name).sort();

  it.each([
    ['error_2026-12-29_16-57-01.log', 'error'],
    ['warning_2026-12-29_16-57-01.log', 'warning'],
    ['INFO_2026-12-29.LOG', 'info'],
    ['server_console.log', 'console'],
    ['filesystem.log', 'console'],
    ['ErrorMessage_DayZServer_x64_2026-12-29.mdmp', 'dump'],
    ['FROZEN_DayZServer_x64_2026-12-29.mdmp', 'dump'],
  ])('classifies %s as %s', (name, category) => {
    expect(classifyProfileLogFile(name)).toBe(category);
  });

  it.each([
    'information.log',
    'error.log',
    'error.txt',
    'ban.txt',
    'serverDZ.cfg',
    'server_console.log.bak',
    'my_filesystem.log',
    'warning_2026-12-29.txt',
    'install/error_2026-12-29.log',
  ])('does not treat %s as a log', name => {
    expect(classifyProfileLogFile(name)).toBeNull();
  });

  it('counts the top level of both folders, and nothing in subfolders or behind links', async () => {
    const { installDir, profilesDir } = makeFolders();
    const outside = makeFolders().installDir;
    writeFileSync(path.join(outside, 'error_2026-12-01.log'), 'outside');
    for (const dir of [installDir, profilesDir]) {
      writeFileSync(path.join(dir, 'error_2026-12-01.log'), 'aa');
      writeFileSync(path.join(dir, 'warning_2026-12-01.log'), 'bbb');
      writeFileSync(path.join(dir, 'info_2026-12-01.log'), 'c');
      writeFileSync(path.join(dir, 'filesystem.log'), 'dddd');
      writeFileSync(path.join(dir, 'information.log'), 'no');
      mkdirSync(path.join(dir, 'logs'));
      writeFileSync(path.join(dir, 'logs', 'error_2026-12-02.log'), 'nested');
      symlinkSync(outside, path.join(dir, 'script_linked.log'), 'junction');
    }
    writeFileSync(path.join(installDir, 'server_console.log'), 'eeeee');

    const storage = await buildServerLogStorage(
      { profilesDir, installDir },
      path.join(installDir, 'no-archives'),
    );

    expect(storage.categories.error).toEqual({ fileCount: 2, totalBytes: 4 });
    expect(storage.categories.warning).toEqual({ fileCount: 2, totalBytes: 6 });
    expect(storage.categories.info).toEqual({ fileCount: 2, totalBytes: 2 });
    expect(storage.categories.console).toEqual({ fileCount: 3, totalBytes: 13 });
    expect(storage.categories.script).toEqual({ fileCount: 0, totalBytes: 0 });
    expect(storage.hot).toEqual({ fileCount: 9, totalBytes: 25 });
  });

  it('marks install-folder files and orders both folders newest first', async () => {
    const { installDir, profilesDir } = makeFolders();
    const write = (dir: string, name: string, mtime: Date) => {
      writeFileSync(path.join(dir, name), 'x');
      utimesSync(path.join(dir, name), mtime, mtime);
    };
    write(profilesDir, 'a.mdmp', ago(3000));
    write(installDir, 'b.mdmp', ago(2000));
    write(profilesDir, 'c.mdmp', ago(1000));

    const files = await scanLogFolders({ profilesDir, installDir });

    expect(files.map(f => [f.name, f.inInstall])).toEqual([
      ['c.mdmp', undefined],
      ['b.mdmp', true],
      ['a.mdmp', undefined],
    ]);
  });

  it.each([
    ['archives', {}, 1, 0],
    ['deletes', { archiveEnabled: false }, 0, 1],
  ])('%s a just-written server_console.log of an idle folder', (_l, rules, archived, deleted) => {
    const result = plan([log('server_console.log', 0)], IDLE, rules);

    expect(result.preview.logsToArchiveCount).toBe(archived);
    expect(result.preview.logsToDeleteCount).toBe(deleted);
  });

  it('keeps a fresh filesystem.log: only server_console.log ignores age', () => {
    const result = plan([log('filesystem.log', MS_PER_DAY)], IDLE);

    expect(result.logsToArchive).toEqual([]);
    expect(result.logsToDelete).toEqual([]);
  });

  it('leaves server_console.log alone while its folder is busy', () => {
    const result = plan([log('server_console.log', 20 * MS_PER_DAY)], {
      profiles: ago(MS_PER_DAY),
      install: 'idle',
    });

    expect(result.logsToArchive).toEqual([]);
    expect(result.preview.skippedActiveFiles).toBe(1);
  });

  it('cleans only what predates the writer start in a busy folder, keeping the newest per family', () => {
    const since = ago(10 * MS_PER_DAY);
    const logs = [
      log('error_2026-12-08.log', 9 * MS_PER_DAY),
      log('error_2026-12-05.log', 10 * MS_PER_DAY),
      log('error_2026-12-01.log', 16 * MS_PER_DAY),
      log('warning_2026-12-01.log', 16 * MS_PER_DAY),
      log('filesystem.log', 12 * MS_PER_DAY),
      log('server_console.log', 11 * MS_PER_DAY),
      log('since_start.mdmp', 9 * MS_PER_DAY),
      log('before_start.mdmp', 11 * MS_PER_DAY),
    ];

    const result = plan(logs, { profiles: since, install: 'idle' }, { maxCrashDumps: 0 });

    expect(names(result.logsToArchive)).toEqual(['error_2026-12-01.log']);
    expect(names(result.dumpsToDelete)).toEqual(['before_start.mdmp']);
    expect(result.preview.skippedActiveFiles).toBe(6);
    expect(result.preview.serverStopped).toBe(false);
  });

  it('keeps the newest file of a family in each folder separately', () => {
    const logs = [
      log('error_2026-12-02.log', 15 * MS_PER_DAY),
      log('error_2026-12-01.log', 16 * MS_PER_DAY, { inInstall: true }),
    ];

    const result = plan(logs, { profiles: ago(0), install: ago(0) });

    expect(result.logsToArchive).toEqual([]);
  });

  it('removes nothing from a folder whose writer start time is unknown, but cleans the other', () => {
    const logs = [
      log('error_2026-12-02.log', 15 * MS_PER_DAY, { inInstall: true }),
      log('error_2026-12-01.log', 16 * MS_PER_DAY, { inInstall: true }),
      log('old.mdmp', 16 * MS_PER_DAY, { inInstall: true }),
      log('warning_2026-12-01.log', 16 * MS_PER_DAY),
    ];

    const result = plan(logs, { profiles: 'idle', install: null }, { maxCrashDumps: 0 });

    expect(names(result.logsToArchive)).toEqual(['warning_2026-12-01.log']);
    expect(result.dumpsToDelete).toEqual([]);
    expect(result.preview.skippedActiveFiles).toBe(3);
  });

  it('keeps the newest maxCrashDumps across both folders together', () => {
    const logs = [
      log('p1.mdmp', 1000),
      log('i1.mdmp', 2000, { inInstall: true }),
      log('p2.mdmp', 3000),
      log('i2.mdmp', 4000, { inInstall: true }),
    ];

    const result = plan(logs, IDLE, { maxCrashDumps: 2 });

    expect(names(result.dumpsToDelete)).toEqual(['i2.mdmp', 'p2.mdmp']);
    expect(result.logsToArchive).toEqual([]);
  });
});
