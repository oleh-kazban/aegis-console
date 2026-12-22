import { z } from 'zod';

/** SSE `task.progress`: background task created, updated, or finished. */
export const TASK_PROGRESS_EVENT = 'task.progress';

export const BACKGROUND_TASK_KINDS = [
  'mod_download',
  'mod_batch_download',
  'mod_verify',
  'server_update',
  'server_verify',
] as const;
export const backgroundTaskKindSchema = z.enum(BACKGROUND_TASK_KINDS);
export type BackgroundTaskKind = z.infer<typeof backgroundTaskKindSchema>;

export const BACKGROUND_TASK_STATES = ['running', 'succeeded', 'failed', 'cancelled'] as const;
export const backgroundTaskStateSchema = z.enum(BACKGROUND_TASK_STATES);
export type BackgroundTaskState = z.infer<typeof backgroundTaskStateSchema>;

export const backgroundTaskProgressSchema = z.object({
  percent: z.number().min(0).max(100).nullable(),
  phase: z.string(),
  currentItem: z.string().nullable().optional(),
  completedItems: z.number().int().nonnegative().optional(),
  totalItems: z.number().int().nonnegative().optional(),
});
export type BackgroundTaskProgressDto = z.infer<typeof backgroundTaskProgressSchema>;

export const backgroundTaskSchema = z.object({
  id: z.uuid(),
  kind: backgroundTaskKindSchema,
  serverId: z.string().nullable(),
  label: z.string().min(1),
  state: backgroundTaskStateSchema,
  progress: backgroundTaskProgressSchema,
  message: z.string().nullable(),
  errorCode: z.string().nullable(),
  /** True when a succeeded run finished only part of its items. */
  partial: z.boolean().optional(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type BackgroundTaskDto = z.infer<typeof backgroundTaskSchema>;

export const backgroundTasksListResponseSchema = z.object({
  tasks: z.array(backgroundTaskSchema),
});
export type BackgroundTasksListResponseDto = z.infer<typeof backgroundTasksListResponseSchema>;

export const taskProgressEventSchema = z.object({
  task: backgroundTaskSchema,
});
export type TaskProgressEventDto = z.infer<typeof taskProgressEventSchema>;

export const taskAcceptedResponseSchema = z.object({
  task: backgroundTaskSchema,
});
export type TaskAcceptedResponseDto = z.infer<typeof taskAcceptedResponseSchema>;
