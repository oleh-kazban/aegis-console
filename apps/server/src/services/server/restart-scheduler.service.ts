import { and, eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';

import {
  FINAL_WARNING_SEC,
  SERVER_RESTART_FAILED_EVENT,
  SERVER_STATUS,
  type ServerRestartFailedEventDto,
} from '@aegis/api-contracts';
import { type DsmDatabase, type Server, serverRestartSchedules, servers } from '@aegis/database';

import { occurrencesAround, SCHEDULED_RUN_GRACE_MS } from './restart-occurrence';
import type { GracefulStopOptions } from './server-lifecycle.service';

/** Default poll cadence for checking enabled daily restart schedules (DSM-00241). */
export const DEFAULT_SCHEDULER_INTERVAL_MS = 10_000;

export type SchedulerLogger = Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;

export interface RestartExecutor {
  restart(serverId: string, options?: GracefulStopOptions): Promise<Server>;
}

export interface RestartSchedulerOptions {
  db: DsmDatabase;
  lifecycle: RestartExecutor;
  /** Event sink for failed scheduled restarts (`server.restart.failed`). */
  broadcast?: (event: string, data: ServerRestartFailedEventDto) => void;
  logger?: SchedulerLogger;
  /** Called once a scheduled restart has been accepted. */
  onTriggered?: (restart: {
    serverId: string;
    scheduleId: string;
    timeOfDay: string;
    delaySec: number;
  }) => void;
  clock?: () => number;
  /** @default 10_000 */
  intervalMs?: number;
}

interface CandidateOccurrence {
  scheduleId: string;
  timeOfDay: string;
  scheduledAt: number;
}

/** Lead time (ms) before a scheduled restart when the first player warning should go out. */
function warningLeadMs(server: Server): number {
  const maxMinutes = server.playerWarningMinutes.reduce((max, value) => Math.max(max, value), 0);
  return Math.max(maxMinutes * 60, FINAL_WARNING_SEC) * 1000;
}

function errorCodeOf(error: unknown, fallback: string): string {
  const code = (error as { errorCode?: unknown } | null)?.errorCode;
  return typeof code === 'string' ? code : fallback;
}

/**
 * Evaluates per-server daily restart schedules on a timer (DSM-00241, DSM-00242).
 *
 * - A run belongs to its own time: more than `SCHEDULED_RUN_GRACE_MS` late (Aegis closed, host
 *   asleep, slow poll) or saved at/after that time, it is skipped and logged, never replayed.
 * - A running, free server inside its warning lead window gets
 *   `ServerLifecycleService.restart(serverId, { delaySec, scheduleId })`, so players see the usual
 *   countdown and the operator can see or cancel it.
 * - A stopped or busy server is re-checked until the scheduled time, then the run is skipped.
 * - `lastHandledAt` persists what is done, so a cancelled run stays cancelled across restarts.
 * - Servers are evaluated independently; one slow RCON never delays another server.
 */
export class RestartSchedulerService {
  private readonly clock: () => number;
  private readonly intervalMs: number;
  private readonly busy = new Set<string>();
  /** Scheduled time whose failure was already reported, per schedule. */
  private readonly reportedFailures = new Map<string, number>();
  private startedAt: number;
  private lastTickAt: number;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(private readonly options: RestartSchedulerOptions) {
    this.clock = options.clock ?? Date.now;
    this.intervalMs = options.intervalMs ?? DEFAULT_SCHEDULER_INTERVAL_MS;
    const initial = this.clock();
    this.startedAt = initial;
    this.lastTickAt = initial;
  }

  start(): void {
    if (this.timer || this.closed) {
      return;
    }
    const now = this.clock();
    this.startedAt = now;
    this.lastTickAt = now;
    this.scheduleNext();
  }

  close(): void {
    this.closed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Evaluates all enabled schedules once at `clock()`; a server still busy from an earlier tick is
   * left out. Safe to call directly in tests.
   */
  async tick(): Promise<void> {
    if (this.closed) {
      return;
    }
    const jobs: Promise<void>[] = [];
    for (const [serverId, candidates] of this.collectCandidates(this.clock())) {
      if (!this.busy.has(serverId)) {
        jobs.push(this.evaluateServer(serverId, candidates));
      }
    }
    await Promise.all(jobs);
  }

  private scheduleNext(): void {
    if (this.closed) {
      return;
    }
    this.timer = setTimeout(() => {
      // Not awaited: the next poll must not wait for a slow server.
      void this.tick().catch(error => {
        this.options.logger?.error({ err: error }, 'Restart schedule check failed');
      });
      this.scheduleNext();
    }, this.intervalMs);
    this.timer.unref();
  }

  /** Occurrences not handled yet, per server, in chronological order. */
  private collectCandidates(now: number): Map<string, CandidateOccurrence[]> {
    // Today's past runs, plus yesterday's only when the last tick was before them.
    const since = Math.min(this.lastTickAt, new Date(now).setHours(0, 0, 0, 0));

    const rows = this.options.db
      .select()
      .from(serverRestartSchedules)
      .where(eq(serverRestartSchedules.enabled, true))
      .all();
    // Advanced only after a successful read, so a failed poll loses no skipped run.
    this.lastTickAt = now;

    const byServer = new Map<string, CandidateOccurrence[]>();
    for (const { id: scheduleId, serverId, timeOfDay, lastHandledAt } of rows) {
      const due = occurrencesAround(now, timeOfDay)
        .filter(at => at >= since && at > (lastHandledAt?.getTime() ?? 0))
        .map(scheduledAt => ({ scheduleId, timeOfDay, scheduledAt }));
      byServer.set(serverId, [...(byServer.get(serverId) ?? []), ...due]);
    }
    for (const candidates of byServer.values()) {
      candidates.sort((a, b) => a.scheduledAt - b.scheduledAt);
    }
    return byServer;
  }

  private async evaluateServer(serverId: string, candidates: CandidateOccurrence[]): Promise<void> {
    this.busy.add(serverId);
    try {
      for (const candidate of candidates) {
        if (this.closed) {
          return;
        }
        await this.evaluateCandidate(serverId, candidate);
      }
    } catch (error) {
      this.options.logger?.error({ err: error, serverId }, 'Restart schedule check failed');
    } finally {
      this.busy.delete(serverId);
    }
  }

  private async evaluateCandidate(
    serverId: string,
    { scheduleId, timeOfDay, scheduledAt }: CandidateOccurrence,
  ): Promise<void> {
    // Re-read: the schedule or the server may have changed since the tick began.
    const schedule = this.options.db
      .select()
      .from(serverRestartSchedules)
      .where(eq(serverRestartSchedules.id, scheduleId))
      .get();
    const server = this.options.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server || !schedule?.enabled || schedule.timeOfDay !== timeOfDay) {
      return;
    }
    const previousHandledAt = schedule.lastHandledAt;
    if (previousHandledAt && previousHandledAt.getTime() >= scheduledAt) {
      return;
    }

    const now = this.clock();
    const due = now >= scheduledAt;
    if (!due && scheduledAt - now > warningLeadMs(server)) {
      return;
    }

    const context = { serverId, scheduleId, timeOfDay };
    const skip = (reason: string, details: object = {}) => {
      this.setHandledAt(scheduleId, new Date(scheduledAt));
      this.options.logger?.info({ ...context, ...details }, `Scheduled restart skipped: ${reason}`);
    };

    if (
      due &&
      (now - scheduledAt > SCHEDULED_RUN_GRACE_MS ||
        scheduledAt <= this.startedAt ||
        scheduledAt <= schedule.updatedAt.getTime())
    ) {
      skip('its time had already passed');
      return;
    }
    // Before the scheduled time the server can still start, or finish what it is doing.
    if (server.status !== SERVER_STATUS.RUNNING) {
      if (due) skip('server is not running', { status: server.status });
      return;
    }
    if (server.pendingStopAt !== null || server.restartRequested) {
      if (due) skip('stop or restart already pending');
      return;
    }

    const delaySec = due ? 0 : Math.ceil((scheduledAt - now) / 1000);
    await this.requestRestart(context, scheduledAt, delaySec, previousHandledAt);
  }

  private async requestRestart(
    context: { serverId: string; scheduleId: string; timeOfDay: string },
    scheduledAt: number,
    delaySec: number,
    previousHandledAt: Date | null,
  ): Promise<void> {
    const { serverId, scheduleId } = context;
    // Marked before the request, so a cancel or an edit made while it runs wins.
    this.setHandledAt(scheduleId, new Date(scheduledAt));

    try {
      await this.options.lifecycle.restart(serverId, { delaySec, scheduleId });
      this.options.logger?.info({ ...context, delaySec }, 'Scheduled restart triggered');
    } catch (error) {
      this.releaseHandled(scheduleId, scheduledAt, previousHandledAt);
      // Retried on later ticks; report only the first failure of this run.
      if (this.reportedFailures.get(scheduleId) === scheduledAt) {
        return;
      }
      this.reportedFailures.set(scheduleId, scheduledAt);
      const errorCode = errorCodeOf(error, 'SERVER_STOP_FAILED');
      const message = error instanceof Error ? error.message : 'Unknown scheduled restart error.';
      this.options.logger?.error(
        { ...context, errorCode, reason: message },
        'Scheduled restart failed',
      );
      this.options.broadcast?.(SERVER_RESTART_FAILED_EVENT, {
        serverId,
        phase: 'stop',
        errorCode,
        message,
      });
      return;
    }
    // Outside the try: a failing listener must not release the run and restart twice.
    this.options.onTriggered?.({ ...context, delaySec });
  }

  private setHandledAt(scheduleId: string, lastHandledAt: Date | null): void {
    this.options.db
      .update(serverRestartSchedules)
      .set({ lastHandledAt })
      .where(eq(serverRestartSchedules.id, scheduleId))
      .run();
  }

  /** Undoes the mark of a failed request, unless the schedule was edited meanwhile. */
  private releaseHandled(scheduleId: string, scheduledAt: number, previous: Date | null): void {
    this.options.db
      .update(serverRestartSchedules)
      .set({ lastHandledAt: previous })
      .where(
        and(
          eq(serverRestartSchedules.id, scheduleId),
          eq(serverRestartSchedules.lastHandledAt, new Date(scheduledAt)),
        ),
      )
      .run();
  }
}
