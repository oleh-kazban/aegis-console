import { z } from 'zod';

/** Log storage categories of the profiles and server install folders (DSM-00381, DSM-00441). */
export const LOG_STORAGE_CATEGORY_VALUES = [
  'rpt',
  'adm',
  'script',
  'crash',
  'error',
  'warning',
  'info',
  'console',
  'dump',
] as const;
export const logStorageCategorySchema = z.enum(LOG_STORAGE_CATEGORY_VALUES);
export type LogStorageCategory = z.infer<typeof logStorageCategorySchema>;

export const LOG_CLEANUP_TRIGGER_VALUES = ['manual', 'on_stop', 'daily_sweep'] as const;
export const logCleanupTriggerSchema = z.enum(LOG_CLEANUP_TRIGGER_VALUES);
export type LogCleanupTrigger = z.infer<typeof logCleanupTriggerSchema>;

export const LOG_HOT_RETENTION_MIN_DAYS = 1;
export const LOG_HOT_RETENTION_MAX_DAYS = 365;
export const LOG_ARCHIVE_RETENTION_MIN_DAYS = 1;
export const LOG_ARCHIVE_RETENTION_MAX_DAYS = 3650;
export const LOG_MAX_ARCHIVE_MIN_BYTES = 10 * 1024 * 1024; // 10 MiB
export const LOG_MAX_ARCHIVE_MAX_BYTES = 500 * 1024 * 1024 * 1024; // 500 GiB
export const LOG_MAX_CRASH_DUMPS_MIN = 0;
export const LOG_MAX_CRASH_DUMPS_MAX = 100;

/** Strict plain-filename pattern for daily log archive bundles. */
export const LOG_ARCHIVE_FILE_PATTERN = /^logs-\d{4}-\d{2}-\d{2}(?:-\d+)?\.zip$/;

/** Default per-server log retention policy when no row exists yet. */
export const LOG_RETENTION_DEFAULTS = {
  enabled: false,
  hotRetentionDays: 7,
  archiveEnabled: true,
  archiveRetentionDays: 30,
  maxArchiveBytes: null,
  maxCrashDumps: 5,
  runOnStop: true,
  dailySweepEnabled: true,
} as const;

export const logCleanupSummarySchema = z.object({
  trigger: logCleanupTriggerSchema,
  completedAt: z.iso.datetime(),
  archivedFiles: z.number().int().nonnegative(),
  archivesCreated: z.number().int().nonnegative(),
  deletedLogs: z.number().int().nonnegative(),
  deletedDumps: z.number().int().nonnegative(),
  deletedArchives: z.number().int().nonnegative(),
  reclaimedBytes: z.number().int().nonnegative(),
  skippedActiveFiles: z.number().int().nonnegative(),
  errors: z.array(z.string()),
});
export type LogCleanupSummaryDto = z.infer<typeof logCleanupSummarySchema>;

const logRetentionPolicySettingsSchema = z.object({
  enabled: z.boolean(),
  hotRetentionDays: z
    .number()
    .int()
    .min(LOG_HOT_RETENTION_MIN_DAYS)
    .max(LOG_HOT_RETENTION_MAX_DAYS),
  archiveEnabled: z.boolean(),
  archiveRetentionDays: z
    .number()
    .int()
    .min(LOG_ARCHIVE_RETENTION_MIN_DAYS)
    .max(LOG_ARCHIVE_RETENTION_MAX_DAYS)
    .nullable(),
  maxArchiveBytes: z
    .number()
    .int()
    .min(LOG_MAX_ARCHIVE_MIN_BYTES)
    .max(LOG_MAX_ARCHIVE_MAX_BYTES)
    .nullable(),
  maxCrashDumps: z.number().int().min(LOG_MAX_CRASH_DUMPS_MIN).max(LOG_MAX_CRASH_DUMPS_MAX),
  runOnStop: z.boolean(),
  dailySweepEnabled: z.boolean(),
});

/** `GET /servers/:id/logs/retention` and `PUT /servers/:id/logs/retention` response. */
export const logRetentionPolicySchema = logRetentionPolicySettingsSchema.extend({
  lastRunAt: z.iso.datetime().nullable(),
  lastRunSummary: logCleanupSummarySchema.nullable(),
  updatedAt: z.iso.datetime().nullable(),
});
export type LogRetentionPolicyDto = z.infer<typeof logRetentionPolicySchema>;

/** `PUT /servers/:id/logs/retention` request body (and optional override for cleanup preview). */
export const updateLogRetentionPolicySchema = logRetentionPolicySettingsSchema;
export type UpdateLogRetentionPolicyDto = z.infer<typeof updateLogRetentionPolicySchema>;

export const logStorageBucketSchema = z.object({
  fileCount: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
});
export type LogStorageBucketDto = z.infer<typeof logStorageBucketSchema>;

/** `GET /servers/:id/logs/storage`: live size and count breakdown of DayZ logs and archives. */
export const serverLogStorageSchema = z.object({
  categories: z.object({
    rpt: logStorageBucketSchema,
    adm: logStorageBucketSchema,
    script: logStorageBucketSchema,
    crash: logStorageBucketSchema,
    error: logStorageBucketSchema,
    warning: logStorageBucketSchema,
    info: logStorageBucketSchema,
    console: logStorageBucketSchema,
    dump: logStorageBucketSchema,
  }),
  hot: logStorageBucketSchema,
  archives: logStorageBucketSchema,
  totalBytes: z.number().int().nonnegative(),
  scannedAt: z.iso.datetime(),
});
export type ServerLogStorageDto = z.infer<typeof serverLogStorageSchema>;

/** `POST /servers/:id/logs/cleanup/preview`: dry-run plan of files eligible for archive/prune. */
export const logCleanupPreviewSchema = z.object({
  serverStopped: z.boolean(),
  logsToArchiveCount: z.number().int().nonnegative(),
  logsToArchiveBytes: z.number().int().nonnegative(),
  logsToDeleteCount: z.number().int().nonnegative(),
  logsToDeleteBytes: z.number().int().nonnegative(),
  dumpsToDeleteCount: z.number().int().nonnegative(),
  dumpsToDeleteBytes: z.number().int().nonnegative(),
  archivesToDeleteCount: z.number().int().nonnegative(),
  archivesToDeleteBytes: z.number().int().nonnegative(),
  estimatedReclaimableBytes: z.number().int().nonnegative(),
  skippedActiveFiles: z.number().int().nonnegative(),
});
export type LogCleanupPreviewDto = z.infer<typeof logCleanupPreviewSchema>;

export const logArchiveItemSchema = z.object({
  fileName: z.string().regex(LOG_ARCHIVE_FILE_PATTERN),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sizeBytes: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  /** Files inside the archive; `null` when the archive cannot be read. */
  fileCount: z.number().int().nonnegative().nullable(),
});
export type LogArchiveItemDto = z.infer<typeof logArchiveItemSchema>;

/** `GET /servers/:id/logs/archives`: historical daily log archives, newest first. */
export const serverLogArchivesResponseSchema = z.object({
  archives: z.array(logArchiveItemSchema),
  totalBytes: z.number().int().nonnegative(),
});
export type ServerLogArchivesResponseDto = z.infer<typeof serverLogArchivesResponseSchema>;

/** `DELETE /servers/:id/logs/archives/:fileName` response. */
export const deleteLogArchiveResponseSchema = z.object({
  deleted: z.literal(true),
  fileName: z.string().regex(LOG_ARCHIVE_FILE_PATTERN),
});
export type DeleteLogArchiveResponseDto = z.infer<typeof deleteLogArchiveResponseSchema>;

/** `POST /servers/:id/logs/archives/:fileName/restore` response. */
export const restoreLogArchiveResponseSchema = z.object({
  fileName: z.string().regex(LOG_ARCHIVE_FILE_PATTERN),
  restoredFiles: z.number().int().nonnegative(),
  skippedExisting: z.number().int().nonnegative(),
  restoredBytes: z.number().int().nonnegative(),
  /** Folders that received at least one file. */
  restoredFolders: z.array(z.enum(['profiles', 'install'])),
  /** Entries that could not be restored. */
  errors: z.array(z.string()),
});
export type RestoreLogArchiveResponseDto = z.infer<typeof restoreLogArchiveResponseSchema>;
