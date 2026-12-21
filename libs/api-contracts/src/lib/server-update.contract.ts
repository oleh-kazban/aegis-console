import { z } from 'zod';

export const SERVER_UPDATE_STATUSES = ['up_to_date', 'update_available', 'unknown'] as const;
export const serverUpdateStatusEnum = z.enum(SERVER_UPDATE_STATUSES);
export type ServerUpdateStatus = z.infer<typeof serverUpdateStatusEnum>;

export const serverUpdateStatusSchema = z.object({
  status: serverUpdateStatusEnum,
  appId: z.number().int().positive(),
  branch: z.string().min(1),
  installedBuildId: z.string().nullable(),
  latestBuildId: z.string().nullable(),
  installedUpdatedAt: z.iso.datetime().nullable(),
  checkedAt: z.iso.datetime(),
  reason: z.string().nullable(),
});
export type ServerUpdateStatusDto = z.infer<typeof serverUpdateStatusSchema>;

export const serverUpdateStatusQuerySchema = z.object({
  refresh: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .optional()
    .default(false)
    .transform(val => val === true || val === 'true' || val === '1'),
});
export type ServerUpdateStatusQueryDto = z.input<typeof serverUpdateStatusQuerySchema>;

export const SERVER_UPDATE_MODES = ['update', 'verify'] as const;
export const serverUpdateModeSchema = z.enum(SERVER_UPDATE_MODES);
export type ServerUpdateMode = z.infer<typeof serverUpdateModeSchema>;

export const triggerServerUpdateSchema = z.object({
  mode: serverUpdateModeSchema.default('update'),
});
export type TriggerServerUpdateDto = z.input<typeof triggerServerUpdateSchema>;
