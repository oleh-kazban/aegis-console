import { z } from 'zod';

import { apiErrorParamsSchema } from './error.contract';

/** SSE `task.progress`: background task created, updated, or finished. */
export const TASK_PROGRESS_EVENT = 'task.progress';

export const BACKGROUND_TASK_KINDS = [
  'mod_download',
  'mod_batch_download',
  'mod_verify',
  'server_update',
  'server_verify',
  'server_backup',
  'server_restore',
  'server_wipe',
] as const;
export const backgroundTaskKindSchema = z.enum(BACKGROUND_TASK_KINDS);
export type BackgroundTaskKind = z.infer<typeof backgroundTaskKindSchema>;

/** A restore or wipe task in one of these phases changes server files and cannot be cancelled. */
export const COMMITTED_TASK_PHASES: readonly string[] = ['replacing', 'deleting'];

export const BACKGROUND_TASK_STATES = ['running', 'succeeded', 'failed', 'cancelled'] as const;
export const backgroundTaskStateSchema = z.enum(BACKGROUND_TASK_STATES);
export type BackgroundTaskState = z.infer<typeof backgroundTaskStateSchema>;

export const MOD_TASK_STAGES = [
  'queued',
  'downloading',
  'linking',
  'keys',
  'done',
  'failed',
] as const;
export const modTaskStageSchema = z.enum(MOD_TASK_STAGES);
export type ModTaskStage = z.infer<typeof modTaskStageSchema>;

/** Per-mod failure reason codes. `reasonCode` stays a plain string so a later code never breaks an old client. */
export const MOD_FAILURE_REASON_CODES = [
  'REAL_FOLDER_EXISTS',
  'CONTENT_MISSING',
  'META_MISMATCH',
  'MOD_REMOVED',
  'LINK_FAILED',
  'KEYS_FAILED',
  'STEAMCMD_ITEM_ERROR',
  'STEAMCMD_EXIT',
  'NO_RESULT',
] as const;
export type ModFailureReasonCode = (typeof MOD_FAILURE_REASON_CODES)[number];

export const MAX_TASK_ITEMS = 500;
export const MAX_TASK_ITEM_REASON_LENGTH = 300;

export const backgroundTaskItemSchema = z.object({
  modId: z.uuid(),
  workshopId: z.string(),
  name: z.string(),
  stage: modTaskStageSchema,
  outcome: z.enum(['done', 'failed']).optional(),
  failedAtStage: modTaskStageSchema.optional(),
  reasonCode: z.string().optional(),
  reason: z.string().max(MAX_TASK_ITEM_REASON_LENGTH).optional(),
  /** When the current stage began; absent while queued. */
  stageStartedAt: z.iso.datetime().optional(),
});
export type BackgroundTaskItemDto = z.infer<typeof backgroundTaskItemSchema>;

export const backgroundTaskProgressSchema = z.object({
  percent: z.number().min(0).max(100).nullable(),
  phase: z.string(),
  currentItem: z.string().nullable().optional(),
  completedItems: z.number().int().nonnegative().optional(),
  totalItems: z.number().int().nonnegative().optional(),
  /** 1-based position of the mod being processed. */
  currentIndex: z.number().int().positive().optional(),
  items: z.array(backgroundTaskItemSchema).max(MAX_TASK_ITEMS).optional(),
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
  /** Params of `errorCode`, set only on a failed task. */
  errorParams: apiErrorParamsSchema.optional(),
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
