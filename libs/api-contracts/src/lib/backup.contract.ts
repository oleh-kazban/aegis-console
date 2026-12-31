import { z } from 'zod';

/** File name of a finished backup: `backup-YYYYMMDD-HHmmss-SSSZ.zip` (UTC), safety backups suffixed. */
export const SERVER_BACKUP_ID_REGEX =
  /^backup-\d{8}-\d{6}-\d{3}Z(-pre-(restore|wipe|restart))?\.zip$/;

/** Bounds of "keep only the latest N backups". */
export const SERVER_BACKUP_KEEP_LAST_MIN = 1;
export const SERVER_BACKUP_KEEP_LAST_MAX = 1000;

export const serverBackupSchema = z.object({
  id: z.string().regex(SERVER_BACKUP_ID_REGEX),
  createdAt: z.iso.datetime(),
  sizeBytes: z.number().int().nonnegative(),
  /** Files from the server, without the manifest; `null` when the archive cannot be read. */
  fileCount: z.number().int().nonnegative().nullable(),
  /** Why it was made: by hand, or automatically before a restore, a wipe or a scheduled restart. */
  reason: z.enum(['manual', 'pre_restore', 'pre_wipe', 'pre_restart']),
});
export type ServerBackupDto = z.infer<typeof serverBackupSchema>;

export const serverBackupListResponseSchema = z.object({
  backups: z.array(serverBackupSchema),
  /** `null` keeps all backups. */
  keepLast: z.number().int().nullable(),
});
export type ServerBackupListResponseDto = z.infer<typeof serverBackupListResponseSchema>;

export const serverBackupDeleteRequestSchema = z.object({
  ids: z.array(z.string().regex(SERVER_BACKUP_ID_REGEX)).min(1).max(1000),
});
export type ServerBackupDeleteRequestDto = z.infer<typeof serverBackupDeleteRequestSchema>;

export const serverBackupRetentionSchema = z
  .object({
    keepLast: z
      .number()
      .int()
      .min(SERVER_BACKUP_KEEP_LAST_MIN)
      .max(SERVER_BACKUP_KEEP_LAST_MAX)
      .nullable(),
  })
  .strict();
export type ServerBackupRetentionDto = z.infer<typeof serverBackupRetentionSchema>;

export const serverBackupDownloadTicketSchema = z.object({ ticket: z.string().min(1) });
export type ServerBackupDownloadTicketDto = z.infer<typeof serverBackupDownloadTicketSchema>;

export const serverRestoreRequestSchema = z.object({ confirm: z.literal('CONFIRM_RESTORE') });
export type ServerRestoreRequestDto = z.infer<typeof serverRestoreRequestSchema>;

export const serverWipeRequestSchema = z.object({ confirm: z.literal('CONFIRM_WIPE') });
export type ServerWipeRequestDto = z.infer<typeof serverWipeRequestSchema>;

export const serverBackupDeleteResponseSchema = z.object({
  deleted: z.number().int().nonnegative(),
});
export type ServerBackupDeleteResponseDto = z.infer<typeof serverBackupDeleteResponseSchema>;
