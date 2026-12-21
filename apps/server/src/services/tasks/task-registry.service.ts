import crypto from 'node:crypto';

import {
  type BackgroundTaskDto,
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
  updateProgress: (patch: Partial<BackgroundTaskProgressDto>, message?: string | null) => void;
}

export interface StartSteamCmdTaskOptions {
  kind: BackgroundTaskKind;
  serverId: string | null;
  label: string;
  initialPhase?: string;
  totalItems?: number;
  run: (ctx: TaskRunContext) => Promise<string | void>;
}

interface InternalTask {
  dto: BackgroundTaskDto;
  controller: AbortController;
  lastBroadcastAt: number;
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

  public startSteamCmdTask(options: StartSteamCmdTaskOptions): BackgroundTaskDto {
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
      },
      message: null,
      errorCode: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };

    const entry: InternalTask = { dto, controller, lastBroadcastAt: Date.now() };
    this.tasks.set(id, entry);
    this.activeSteamCmdTaskId = id;
    this.trimHistory();
    this.broadcast(dto);

    const ctx: TaskRunContext = {
      taskId: id,
      signal: controller.signal,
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
          entry.lastBroadcastAt = now;
          this.broadcast(entry.dto);
        }
      },
    };

    void Promise.resolve()
      .then(() => {
        if (controller.signal.aborted) return;
        return options.run(ctx);
      })
      .then(
        finalMessage => {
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
          this.finish(entry, { state: 'failed', message, errorCode: code });
        },
      );

    return dto;
  }

  public cancel(taskId: string): boolean {
    const entry = this.tasks.get(taskId);
    if (!entry || entry.dto.state !== 'running') {
      return false;
    }
    entry.controller.abort();
    return true;
  }

  public close(): void {
    for (const entry of this.tasks.values()) {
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
      progressPatch?: Partial<BackgroundTaskProgressDto>;
    },
  ): void {
    if (entry.dto.state !== 'running') return;
    entry.dto = {
      ...entry.dto,
      state: outcome.state,
      progress: outcome.progressPatch
        ? { ...entry.dto.progress, ...outcome.progressPatch }
        : entry.dto.progress,
      message: outcome.message,
      errorCode: outcome.errorCode,
      finishedAt: new Date().toISOString(),
    };
    if (this.activeSteamCmdTaskId === entry.dto.id) {
      this.activeSteamCmdTaskId = null;
    }
    entry.lastBroadcastAt = Date.now();
    this.broadcast(entry.dto);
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
