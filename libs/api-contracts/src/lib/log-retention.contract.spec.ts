import { describe, expect, it } from 'vitest';

import {
  deleteLogArchiveResponseSchema,
  LOG_ARCHIVE_FILE_PATTERN,
  LOG_MAX_ARCHIVE_MIN_BYTES,
  LOG_RETENTION_DEFAULTS,
  LOG_STORAGE_CATEGORY_VALUES,
  logArchiveItemSchema,
  logCleanupPreviewSchema,
  logRetentionPolicySchema,
  restoreLogArchiveResponseSchema,
  serverLogArchivesResponseSchema,
  serverLogStorageSchema,
  updateLogRetentionPolicySchema,
} from './log-retention.contract';

describe('log-retention contracts (DSM-00382)', () => {
  it('accepts default retention settings in updateLogRetentionPolicySchema', () => {
    expect(updateLogRetentionPolicySchema.parse(LOG_RETENTION_DEFAULTS)).toEqual(
      LOG_RETENTION_DEFAULTS,
    );
  });

  it('rejects out-of-range retention values', () => {
    expect(
      updateLogRetentionPolicySchema.safeParse({
        ...LOG_RETENTION_DEFAULTS,
        hotRetentionDays: 0,
      }).success,
    ).toBe(false);

    expect(
      updateLogRetentionPolicySchema.safeParse({
        ...LOG_RETENTION_DEFAULTS,
        maxArchiveBytes: LOG_MAX_ARCHIVE_MIN_BYTES - 1,
      }).success,
    ).toBe(false);

    expect(
      updateLogRetentionPolicySchema.safeParse({
        ...LOG_RETENTION_DEFAULTS,
        maxCrashDumps: -1,
      }).success,
    ).toBe(false);
  });

  it('parses a full logRetentionPolicySchema with lastRunSummary', () => {
    const parsed = logRetentionPolicySchema.parse({
      ...LOG_RETENTION_DEFAULTS,
      enabled: true,
      maxArchiveBytes: 5 * 1024 * 1024 * 1024,
      lastRunAt: '2026-12-17T00:00:00.000Z',
      lastRunSummary: {
        trigger: 'on_stop',
        completedAt: '2026-12-17T00:00:00.000Z',
        archivedFiles: 12,
        archivesCreated: 2,
        deletedLogs: 12,
        deletedDumps: 1,
        deletedArchives: 0,
        reclaimedBytes: 120_000_000,
        skippedActiveFiles: 0,
        errors: [],
      },
      updatedAt: '2026-12-17T00:00:00.000Z',
    });

    expect(parsed.lastRunSummary?.trigger).toBe('on_stop');
    expect(parsed.lastRunSummary?.archivedFiles).toBe(12);
  });

  it('validates storage inventory and cleanup preview payloads', () => {
    const storage = serverLogStorageSchema.parse({
      categories: {
        rpt: { fileCount: 10, totalBytes: 50_000 },
        adm: { fileCount: 8, totalBytes: 20_000 },
        script: { fileCount: 10, totalBytes: 10_000 },
        crash: { fileCount: 1, totalBytes: 5_000 },
        error: { fileCount: 0, totalBytes: 0 },
        warning: { fileCount: 0, totalBytes: 0 },
        info: { fileCount: 0, totalBytes: 0 },
        console: { fileCount: 0, totalBytes: 0 },
        dump: { fileCount: 2, totalBytes: 200_000_000 },
      },
      hot: { fileCount: 31, totalBytes: 200_085_000 },
      archives: { fileCount: 3, totalBytes: 1_500_000 },
      totalBytes: 201_585_000,
      scannedAt: '2026-12-17T00:00:00.000Z',
    });
    expect(storage.hot.fileCount).toBe(31);

    const preview = logCleanupPreviewSchema.parse({
      serverStopped: true,
      logsToArchiveCount: 6,
      logsToArchiveBytes: 40_000,
      logsToDeleteCount: 0,
      logsToDeleteBytes: 0,
      dumpsToDeleteCount: 1,
      dumpsToDeleteBytes: 100_000_000,
      archivesToDeleteCount: 0,
      archivesToDeleteBytes: 0,
      estimatedReclaimableBytes: 100_036_000,
      skippedActiveFiles: 0,
    });
    expect(preview.estimatedReclaimableBytes).toBe(100_036_000);
  });

  it('requires every category bucket of both folders (DSM-00441)', () => {
    const bucket = { fileCount: 0, totalBytes: 0 };
    const categories = Object.fromEntries(LOG_STORAGE_CATEGORY_VALUES.map(c => [c, bucket]));

    expect(LOG_STORAGE_CATEGORY_VALUES).toEqual([
      'rpt',
      'adm',
      'script',
      'crash',
      'error',
      'warning',
      'info',
      'console',
      'dump',
    ]);
    for (const category of ['error', 'warning', 'info', 'console']) {
      const rest = Object.fromEntries(
        Object.entries(categories).filter(([key]) => key !== category),
      );
      expect(serverLogStorageSchema.shape.categories.safeParse(rest).success).toBe(false);
    }
  });

  it('requires the restored folders and errors of a restore, and no other folder name', () => {
    const result = {
      fileName: 'logs-2026-12-16.zip',
      restoredFiles: 1,
      skippedExisting: 0,
      restoredBytes: 1,
      restoredFolders: ['profiles', 'install'],
      errors: ['x'],
    };
    const parses = (value: object) => restoreLogArchiveResponseSchema.safeParse(value).success;

    expect(parses(result)).toBe(true);
    expect(parses({ ...result, restoredFolders: ['mpmissions'] })).toBe(false);
    expect(parses({ ...result, restoredFolders: undefined })).toBe(false);
    expect(parses({ ...result, errors: undefined })).toBe(false);
  });

  it('enforces strict plain archive filenames and rejects path traversal', () => {
    expect(LOG_ARCHIVE_FILE_PATTERN.test('logs-2026-12-16.zip')).toBe(true);
    expect(LOG_ARCHIVE_FILE_PATTERN.test('logs-2026-12-16-2.zip')).toBe(true);
    expect(LOG_ARCHIVE_FILE_PATTERN.test('../logs-2026-12-16.zip')).toBe(false);
    expect(LOG_ARCHIVE_FILE_PATTERN.test('logs-2026-12-16.tar.gz')).toBe(false);

    const item = logArchiveItemSchema.parse({
      fileName: 'logs-2026-12-16.zip',
      date: '2026-12-16',
      sizeBytes: 42_000,
      createdAt: '2026-12-17T00:00:00.000Z',
      fileCount: null,
    });
    expect(logArchiveItemSchema.safeParse({ ...item, fileCount: -1 }).success).toBe(false);
    expect(logArchiveItemSchema.safeParse({ ...item, fileCount: undefined }).success).toBe(false);
    expect(
      serverLogArchivesResponseSchema.parse({ archives: [item], totalBytes: 42_000 }).archives,
    ).toHaveLength(1);

    expect(
      deleteLogArchiveResponseSchema.parse({ deleted: true, fileName: 'logs-2026-12-16.zip' })
        .deleted,
    ).toBe(true);
    expect(
      deleteLogArchiveResponseSchema.safeParse({ deleted: true, fileName: '../evil.zip' }).success,
    ).toBe(false);
  });
});
