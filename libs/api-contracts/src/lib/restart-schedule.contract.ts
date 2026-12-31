import { z } from 'zod';

/** Default daily restart times seeded (disabled) for every server (DSM-00240). */
export const DEFAULT_RESTART_SCHEDULE_TIMES = ['00:00', '06:00', '12:00', '18:00'] as const;

const RESTART_TIME_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** 24-hour wall-clock time (`HH:MM`, 00:00–23:59) in the Aegis host's time zone. */
export const restartTimeOfDaySchema = z
  .string()
  .regex(RESTART_TIME_REGEX, 'Restart time must be in HH:MM format (00:00–23:59)');

export const restartScheduleIdParamSchema = z.object({
  id: z.uuid('Invalid server ID format. Must be a valid UUID.'),
  scheduleId: z.uuid('Invalid schedule ID format. Must be a valid UUID.'),
});
export type RestartScheduleIdParamDto = z.infer<typeof restartScheduleIdParamSchema>;

export const restartScheduleSchema = z.object({
  id: z.uuid(),
  serverId: z.uuid(),
  timeOfDay: restartTimeOfDaySchema,
  enabled: z.boolean(),
  /** Take a full backup while the server is stopped by this scheduled restart. */
  backup: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type RestartScheduleDto = z.infer<typeof restartScheduleSchema>;

export const restartScheduleListResponseSchema = z.object({
  schedules: z.array(restartScheduleSchema),
  /** IANA time zone of the computer running the Aegis server process. */
  hostTimeZone: z.string().min(1),
  /** Earliest upcoming run of the enabled schedules; `null` when there is none. */
  nextRunAt: z.iso.datetime().nullable(),
});
export type RestartScheduleListResponseDto = z.infer<typeof restartScheduleListResponseSchema>;

export const createRestartScheduleSchema = z
  .object({
    timeOfDay: restartTimeOfDaySchema,
    enabled: z.boolean().default(true),
  })
  .strict();
export type CreateRestartScheduleDto = z.input<typeof createRestartScheduleSchema>;

export const updateRestartScheduleSchema = z
  .object({
    timeOfDay: restartTimeOfDaySchema.optional(),
    enabled: z.boolean().optional(),
    backup: z.boolean().optional(),
  })
  .strict()
  .refine(
    data => data.timeOfDay !== undefined || data.enabled !== undefined || data.backup !== undefined,
    { error: 'At least one field (timeOfDay, enabled or backup) must be provided' },
  );
export type UpdateRestartScheduleDto = z.infer<typeof updateRestartScheduleSchema>;
