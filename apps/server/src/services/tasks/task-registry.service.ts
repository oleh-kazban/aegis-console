import crypto from 'node:crypto';

import {
  apiErrorParamsSchema,
  type BackgroundTaskDto,
  type BackgroundTaskItemDto,
  type BackgroundTaskKind,
  type BackgroundTaskProgressDto,
  TASK_PROGRESS_EVENT,
} from '@aegis/api-contracts';

import { ServiceError } from '../service-error';

const MAX_RETAINED_TASKS = 30;
const PROGRESS_BROADCAST_MIN_INTERVAL_MS = 150;

export interface TaskRunContext {
  taskId: string;
  signal: AbortSignal;
  /** Call right before the step that publishes the result: the task can no longer be cancelled. */
  commit: () => void;
  updateProgress: (patch: Partial<BackgroundTaskProgressDto>, message?: string | null) => void;
}

export interface StartSteamCmdTaskOptions {
  kind: BackgroundTaskKind;
  serverId: string | null;
  label: string;
  initialPhase?: string;
  totalItems?: number;
  /** Per-mod items (all queued) the progress starts with. */
  initialItems?: BackgroundTaskItemDto[];
  /** Workshop ids the task writes to the shared cache; blocks starting any server that uses them. */
  workshopIds?: readonly string[];
  /** Runs synchronously right before the task registers (no await in between); throw to refuse the start. */
  guard?: () => void;
  run: (ctx: TaskRunContext) => Promise<string | TaskPartialOutcome | void>;
}

/** A run that finished only part of its items; the task still ends `succeeded` with `partial: true`. */
export interface TaskPartialOutcome {
  message: string;
  partial: true;
}

/** Tasks that lock a server's files. */
export type FileTaskKind = 'server_backup' | 'server_restore' | 'server_wipe';

/** The error each locking task answers with. */
export const LOCK_ERRORS = {
  server_backup: { code: 'SERVER_BACKUP_IN_PROGRESS', message: 'A backup is already running.' },
  server_restore: { code: 'SERVER_RESTORE_IN_PROGRESS', message: 'A restore is running.' },
  server_wipe: { code: 'SERVER_WIPE_IN_PROGRESS', message: 'A wipe is running.' },
} as const;

export interface StartBackupTaskOptions extends Pick<StartSteamCmdTaskOptions, 'label' | 'run'> {
  kind: FileTaskKind;
  serverId: string;
  /** Names the server in a conflict error. */
  serverName?: string;
  /** Every server whose files the backup reads; writes to them are refused while it runs. */
  lockedServerIds: readonly string[];
}

interface InternalTask {
  dto: BackgroundTaskDto;
  lockedServerIds: readonly string[];
  serverName?: string;
  workshopIds: readonly string[];
  controller: AbortController;
  committed?: boolean;
  /** Resolves with the final DTO once the run has ended. */
  done?: Promise<BackgroundTaskDto>;
  lastBroadcastAt: number;
  /** Sends the latest DTO once the throttle window ends, so a skipped update is not lost. */
  trailingTimer?: NodeJS.Timeout;
}

/**
 * In-memory background task registry with single-flight SteamCMD locking (DSM-00334).
 * Broadcasts `task.progress` over SSE and supports cooperative cancellation + clean shutdown.
 */
export class BackgroundTaskRegistry {
  private readonly tasks = new Map<string, InternalTask>();
  private activeSteamCmdTaskId: string | null = null;

  constructor(private readonly hub: { broadcast: (event: string, data: unknown) => void }) {}

  public list(): BackgroundTaskDto[] {
    return [...this.tasks.values()]
      .map(entry => entry.dto)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  public get(taskId: string): BackgroundTaskDto | undefined {
    return this.tasks.get(taskId)?.dto;
  }

  public getActiveSteamCmdTask(): BackgroundTaskDto | undefined {
    return this.activeSteamCmdTaskId ? this.tasks.get(this.activeSteamCmdTaskId)?.dto : undefined;
  }

  public isSteamCmdBusy(): boolean {
    return this.activeSteamCmdTaskId !== null;
  }

  /** True while the running SteamCMD task targets this server or writes one of the given Workshop ids. */
  public isServerBlockedBySteamCmd(serverId: string, workshopIds: readonly string[]): boolean {
    const entry = this.activeSteamCmdTaskId ? this.tasks.get(this.activeSteamCmdTaskId) : undefined;
    if (!entry || entry.dto.state !== 'running') return false;
    return (
      entry.dto.serverId === serverId || entry.workshopIds.some(id => workshopIds.includes(id))
    );
  }

  /** True while the running SteamCMD task writes this Workshop id. */
  public isWorkshopIdInUse(workshopId: string): boolean {
    const entry = this.activeSteamCmdTaskId ? this.tasks.get(this.activeSteamCmdTaskId) : undefined;
    return entry?.dto.state === 'running' && entry.workshopIds.includes(workshopId);
  }

  /** The running backup, restore or wipe that holds this server's files. */
  public lockingKind(serverId: string): FileTaskKind | null {
    const entry = this.lockOf(serverId);
    return entry ? (entry.dto.kind as FileTaskKind) : null;
  }

  private lockOf(serverId: string): InternalTask | undefined {
    return [...this.tasks.values()].find(
      entry => entry.dto.state === 'running' && entry.lockedServerIds.includes(serverId),
    );
  }

  private assertUnlocked(serverIds: readonly string[]): void {
    for (const serverId of serverIds) {
      const entry = this.lockOf(serverId);
      if (!entry) continue;
      const { code, message } = LOCK_ERRORS[entry.dto.kind as FileTaskKind];
      throw new ServiceError(
        409,
        code,
        message,
        entry.serverName ? { params: { name: entry.serverName } } : undefined,
      );
    }
  }

  /** These run next to SteamCMD work, one per server. The caller checks the servers are idle. */
  public startBackupTask(options: StartBackupTaskOptions): BackgroundTaskDto {
    const steamCmd = this.getActiveSteamCmdTask();
    if (steamCmd?.serverId && options.lockedServerIds.includes(steamCmd.serverId)) {
      throw new ServiceError(
        409,
        'TASK_CONCURRENCY_CONFLICT',
        `A SteamCMD task is changing these files: ${steamCmd.label}.`,
      );
    }
    this.assertUnlocked(options.lockedServerIds);
    return this.launch(options, options.lockedServerIds, options.serverName);
  }

  public startSteamCmdTask(options: StartSteamCmdTaskOptions): BackgroundTaskDto {
    options.guard?.();
    if (options.serverId !== null) this.assertUnlocked([options.serverId]);
    if (this.activeSteamCmdTaskId !== null) {
      const active = this.tasks.get(this.activeSteamCmdTaskId)?.dto;
      throw new ServiceError(
        409,
        'TASK_CONCURRENCY_CONFLICT',
        active
          ? `Another SteamCMD task is already running: ${active.label}.`
          : 'Another SteamCMD task is already running.',
      );
    }

    const dto = this.launch(options, []);
    this.activeSteamCmdTaskId = dto.id;
    return dto;
  }

  private launch(
    options: StartSteamCmdTaskOptions,
    lockedServerIds: readonly string[],
    serverName?: string,
  ): BackgroundTaskDto {
    const id = crypto.randomUUID();
    const controller = new AbortController();
    const dto: BackgroundTaskDto = {
      id,
      kind: options.kind,
      serverId: options.serverId,
      label: options.label,
      state: 'running',
      progress: {
        percent: 0,
        phase: options.initialPhase ?? 'starting',
        currentItem: null,
        completedItems: options.totalItems !== undefined ? 0 : undefined,
        totalItems: options.totalItems,
        ...(options.initialItems ? { items: options.initialItems } : {}),
      },
      message: null,
      errorCode: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };

    const entry: InternalTask = {
      dto,
      workshopIds: options.workshopIds ?? [],
      lockedServerIds,
      serverName,
      controller,
      lastBroadcastAt: Date.now(),
    };
    this.tasks.set(id, entry);
    this.trimHistory();
    this.broadcast(dto);

    const ctx: TaskRunContext = {
      taskId: id,
      signal: controller.signal,
      commit: () => {
        entry.committed = true;
      },
      updateProgress: (patch, message) => {
        if (entry.dto.state !== 'running') return;
        const prevPhase = entry.dto.progress.phase;
        entry.dto = {
          ...entry.dto,
          progress: { ...entry.dto.progress, ...patch },
          message: message !== undefined ? message : entry.dto.message,
        };
        const now = Date.now();
        const phaseChanged = patch.phase !== undefined && patch.phase !== prevPhase;
        if (phaseChanged || now - entry.lastBroadcastAt >= PROGRESS_BROADCAST_MIN_INTERVAL_MS) {
          this.clearTrailing(entry);
          entry.lastBroadcastAt = now;
          this.broadcast(entry.dto);
        } else {
          this.armTrailing(entry, now);
        }
      },
    };

    entry.done = Promise.resolve()
      .then(() => {
        if (controller.signal.aborted) return;
        return options.run(ctx);
      })
      .then(
        outcome => {
          const finalMessage = typeof outcome === 'object' ? outcome.message : outcome;
          if (controller.signal.aborted) {
            this.finish(entry, {
              state: 'cancelled',
              message: finalMessage ?? 'Task cancelled.',
              errorCode: null,
            });
          } else {
            this.finish(entry, {
              state: 'succeeded',
              message: finalMessage ?? entry.dto.message,
              errorCode: null,
              partial: typeof outcome === 'object' ? outcome.partial : undefined,
              progressPatch:
                entry.dto.progress.totalItems !== undefined
                  ? {
                      percent: 100,
                      phase: 'completed',
                      completedItems: entry.dto.progress.totalItems,
                    }
                  : { percent: 100, phase: 'completed' },
            });
          }
        },
        (err: unknown) => {
          if (controller.signal.aborted) {
            this.finish(entry, {
              state: 'cancelled',
              message: 'Task cancelled.',
              errorCode: null,
            });
            return;
          }
          const code =
            err &&
            typeof err === 'object' &&
            'errorCode' in err &&
            typeof err.errorCode === 'string'
              ? err.errorCode
              : 'INTERNAL_SERVER_ERROR';
          const message = err instanceof Error ? err.message : 'Background task failed.';
          const params = apiErrorParamsSchema.safeParse(
            err && typeof err === 'object' && 'params' in err ? err.params : undefined,
          );
          this.finish(entry, {
            state: 'failed',
            message,
            errorCode: code,
            errorParams: params.success ? params.data : undefined,
          });
        },
      )
      .then(() => entry.dto);

    return dto;
  }

  /** The final DTO of a task, also of one cancelled before it ran. */
  public whenFinished(taskId: string): Promise<BackgroundTaskDto> {
    const done = this.tasks.get(taskId)?.done;
    return done ?? Promise.reject(new Error(`Unknown task: ${taskId}`));
  }

  public cancel(taskId: string): boolean {
    const entry = this.tasks.get(taskId);
    if (!entry || entry.dto.state !== 'running' || entry.committed) {
      return false;
    }
    entry.controller.abort();
    return true;
  }

  public close(): void {
    for (const entry of this.tasks.values()) {
      this.clearTrailing(entry);
      if (entry.dto.state === 'running') {
        entry.controller.abort();
      }
    }
    this.activeSteamCmdTaskId = null;
  }

  private finish(
    entry: InternalTask,
    outcome: {
      state: 'succeeded' | 'failed' | 'cancelled';
      message: string | null;
      errorCode: string | null;
      errorParams?: BackgroundTaskDto['errorParams'];
      partial?: true;
      progressPatch?: Partial<BackgroundTaskProgressDto>;
    },
  ): void {
    if (entry.dto.state !== 'running') return;
    this.clearTrailing(entry);
    entry.dto = {
      ...entry.dto,
      ...(outcome.partial ? { partial: true } : {}),
      state: outcome.state,
      progress: outcome.progressPatch
        ? { ...entry.dto.progress, ...outcome.progressPatch }
        : entry.dto.progress,
      message: outcome.message,
      errorCode: outcome.errorCode,
      ...(outcome.errorParams ? { errorParams: outcome.errorParams } : {}),
      finishedAt: new Date().toISOString(),
    };
    if (this.activeSteamCmdTaskId === entry.dto.id) {
      this.activeSteamCmdTaskId = null;
    }
    entry.lastBroadcastAt = Date.now();
    this.broadcast(entry.dto);
  }

  private armTrailing(entry: InternalTask, now: number): void {
    if (entry.trailingTimer) return;
    const remaining = PROGRESS_BROADCAST_MIN_INTERVAL_MS - (now - entry.lastBroadcastAt);
    entry.trailingTimer = setTimeout(() => {
      entry.trailingTimer = undefined;
      entry.lastBroadcastAt = Date.now();
      this.broadcast(entry.dto);
    }, remaining);
    entry.trailingTimer.unref();
  }

  private clearTrailing(entry: InternalTask): void {
    if (!entry.trailingTimer) return;
    clearTimeout(entry.trailingTimer);
    entry.trailingTimer = undefined;
  }

  private broadcast(task: BackgroundTaskDto): void {
    this.hub.broadcast(TASK_PROGRESS_EVENT, { task });
  }

  private trimHistory(): void {
    if (this.tasks.size <= MAX_RETAINED_TASKS) return;
    const finished = [...this.tasks.values()]
      .filter(entry => entry.dto.state !== 'running')
      .sort((a, b) => a.dto.startedAt.localeCompare(b.dto.startedAt));
    while (this.tasks.size > MAX_RETAINED_TASKS && finished.length > 0) {
      const oldest = finished.shift();
      if (oldest) this.tasks.delete(oldest.dto.id);
    }
  }
}
