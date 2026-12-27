import { z } from 'zod';

/** File name of a finished backup: `backup-YYYYMMDD-HHmmss-SSSZ.zip` (UTC), safety backups suffixed. */
export const SERVER_BACKUP_ID_REGEX = /^backup-\d{8}-\d{6}-\d{3}Z(-pre-(restore|wipe))?\.zip$/;

export const serverBackupSchema = z.object({
  id: z.string().regex(SERVER_BACKUP_ID_REGEX),
  createdAt: z.iso.datetime(),
  sizeBytes: z.number().int().nonnegative(),
  /** Files from the server, without the manifest; `null` when the archive cannot be read. */
  fileCount: z.number().int().nonnegative().nullable(),
  /** Why it was made: by hand, or automatically before a restore or a wipe. */
  reason: z.enum(['manual', 'pre_restore', 'pre_wipe']),
});
export type ServerBackupDto = z.infer<typeof serverBackupSchema>;

export const serverBackupListResponseSchema = z.object({
  backups: z.array(serverBackupSchema),
});
export type ServerBackupListResponseDto = z.infer<typeof serverBackupListResponseSchema>;

export const serverBackupDeleteRequestSchema = z.object({
  ids: z.array(z.string().regex(SERVER_BACKUP_ID_REGEX)).min(1).max(1000),
});
export type ServerBackupDeleteRequestDto = z.infer<typeof serverBackupDeleteRequestSchema>;

export const serverRestoreRequestSchema = z.object({ confirm: z.literal('CONFIRM_RESTORE') });
export type ServerRestoreRequestDto = z.infer<typeof serverRestoreRequestSchema>;

export const serverWipeRequestSchema = z.object({ confirm: z.literal('CONFIRM_WIPE') });
export type ServerWipeRequestDto = z.infer<typeof serverWipeRequestSchema>;

export const serverBackupDeleteResponseSchema = z.object({
  deleted: z.number().int().nonnegative(),
});
export type ServerBackupDeleteResponseDto = z.infer<typeof serverBackupDeleteResponseSchema>;
