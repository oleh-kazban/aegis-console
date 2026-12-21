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
  scanServerLogArchives,
  scanServerLogFiles,
} from './server-log-inventory';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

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
        profilesDir,
        archiveDir,
        new Date('2026-12-17T00:00:00.000Z'),
      );

      expect(storage.categories).toEqual({
        rpt: { fileCount: 1, totalBytes: 100 },
        adm: { fileCount: 1, totalBytes: 50 },
        script: { fileCount: 1, totalBytes: 25 },
        crash: { fileCount: 1, totalBytes: 10 },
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
      const storage = await buildServerLogStorage(null, path.join(os.tmpdir(), 'does-not-exist-x'));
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
        serverStopped: true,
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
        serverStopped: true,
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
        serverStopped: false,
        now,
      });

      expect(plan.logsToArchive.map(f => f.name)).toEqual(['previous.RPT']);
      expect(plan.dumpsToDelete).toEqual([]);
      expect(plan.preview.skippedActiveFiles).toBe(2);
    });
  });
});
