import { eq } from 'drizzle-orm';

import {
  type AuditAction,
  SERVER_AUTO_START_FAILED_EVENT,
  SERVER_EXIT_REASON,
  type ServerAutoStartFailedEventDto,
  type ServerAutoStartReason,
} from '@aegis/api-contracts';
import { type DsmDatabase, type Server, servers } from '@aegis/database';

import {
  AUTO_RESTART_WINDOW_MS,
  type LifecycleLogger,
  type ReadinessProbe,
  type ReconcileResult,
  type ServerLifecycleService,
  STARTABLE,
} from './server-lifecycle.service';

export const AUTO_RESTART_DELAY_MS = 10_000;
/** At most this many automatic restarts within the window; then Aegis gives up. */
export const AUTO_RESTART_LIMIT = 3;

/** Refusals of `lifecycle.start` that happen before a process is launched. */
const REFUSAL_REASONS: Partial<Record<string, ServerAutoStartReason>> = {
  SERVER_BACKUP_IN_PROGRESS: 'backup',
  SERVER_RESTORE_IN_PROGRESS: 'restore',
  SERVER_WIPE_IN_PROGRESS: 'wipe',
  SERVER_SWAP_INCOMPLETE: 'unfinished_file_change',
  SERVER_STEAMCMD_TASK_RUNNING: 'steamcmd_task',
  SERVER_CONFIG_EDIT_IN_PROGRESS: 'config_edit',
  SERVER_LAUNCH_NOT_READY: 'launch_not_ready',
};

type AutoOrigin = 'auto-restart' | 'auto-boot';

export interface ServerAutoStartDeps {
  db: DsmDatabase;
  lifecycle: Pick<
    ServerLifecycleService,
    'start' | 'owedStart' | 'setAutoStartProblem' | 'isClosing'
  >;
  /** Whether something already answers on the query port. */
  portAnswers: ReadinessProbe;
  clock: () => number;
  logger: LifecycleLogger;
  broadcast: (event: string, data: ServerAutoStartFailedEventDto) => void;
  audit: (serverId: string, action: AuditAction, reason?: ServerAutoStartReason) => void;
}

/**
 * Decides when Aegis starts a server on its own: after a crash, with a crash-loop limit
 * (DSM-00418), and when Aegis starts (DSM-00417). Every start goes through `lifecycle.start`.
 */
export class ServerAutoStartService {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly deps: ServerAutoStartDeps) {}

  /** A crash or a failed automatic start: restart after the delay, give up, or report it. */
  handleCrash(serverId: string): void {
    const server = this.find(serverId);
    if (!server) return;
    if (!server.autoRestart) {
      // Nothing retries, so a failed automatic start must not pass unnoticed.
      if (server.autoStarted && server.lastExitReason === SERVER_EXIT_REASON.START_FAILED) {
        this.fail(serverId, 'start_failed');
      }
      return;
    }
    this.deps.audit(serverId, 'serverCrash');
    const now = this.deps.clock();
    const recent = server.autoRestartTimes.filter(at => now - at < AUTO_RESTART_WINDOW_MS);
    if (recent.length >= AUTO_RESTART_LIMIT) {
      this.fail(serverId, 'gave_up');
      return;
    }
    // Stored, so the next start of Aegis carries it out if this one stops during the delay.
    this.deps.db
      .update(servers)
      .set({ autoRestartDueAt: new Date(now + AUTO_RESTART_DELAY_MS) })
      .where(eq(servers.id, serverId))
      .run();
    if (!this.deps.lifecycle.isClosing) this.arm(serverId, AUTO_RESTART_DELAY_MS);
  }

  /** Runs once after reconciliation; does not wait for the starts it begins. */
  boot({ handled, unchecked }: ReconcileResult): void {
    for (const server of this.deps.db.select().from(servers).all()) {
      if (handled.has(server.id)) continue;
      const due = server.autoRestart ? server.autoRestartDueAt : null;
      if (unchecked.has(server.id)) {
        if (server.startWithAegis || due) this.fail(server.id, 'state_unknown');
      } else if (!STARTABLE.includes(server.status)) {
        continue;
      } else if (server.startWithAegis) {
        this.clear(server.id);
        void this.attempt(server.id, 'auto-boot');
      } else if (due) {
        this.arm(server.id, Math.max(0, due.getTime() - this.deps.clock()));
      }
    }
  }

  close(): void {
    for (const serverId of [...this.timers.keys()]) this.clear(serverId);
  }

  private find(serverId: string): Server | undefined {
    return this.deps.db.select().from(servers).where(eq(servers.id, serverId)).get();
  }

  private clear(serverId: string): void {
    clearTimeout(this.timers.get(serverId));
    this.timers.delete(serverId);
  }

  private arm(serverId: string, delayMs: number): void {
    this.clear(serverId);
    const timer = setTimeout(() => {
      this.timers.delete(serverId);
      // A timer can fire a little early by the wall clock, which must not drop the restart.
      const left = (this.find(serverId)?.autoRestartDueAt?.getTime() ?? 0) - this.deps.clock();
      if (left > 0) this.arm(serverId, left);
      else void this.attempt(serverId, 'auto-restart');
    }, delayMs);
    timer.unref();
    this.timers.set(serverId, timer);
  }

  /** The server, if the automatic start asked for by `origin` is still wanted. */
  private wanted(serverId: string, origin: AutoOrigin): Server | null {
    const { lifecycle, clock } = this.deps;
    if (lifecycle.isClosing) return null;
    const server = this.find(serverId);
    if (!server || !STARTABLE.includes(server.status) || lifecycle.owedStart(serverId)) return null;
    if (origin === 'auto-boot') return server.startWithAegis ? server : null;
    const due = server.autoRestartDueAt?.getTime();
    return server.autoRestart && due !== undefined && due <= clock() ? server : null;
  }

  private async attempt(serverId: string, origin: AutoOrigin): Promise<void> {
    const action: AuditAction = origin === 'auto-boot' ? 'serverAutoStart' : 'serverAutoRestart';
    try {
      const server = this.wanted(serverId, origin);
      if (!server) return;
      const answered = await this.deps.portAnswers(server.queryPort);
      // The probe took time: the switch, the server or Aegis itself may have changed.
      if (!this.wanted(serverId, origin)) return;
      if (answered) {
        this.fail(serverId, 'port_in_use');
        return;
      }
      await this.deps.lifecycle.start(serverId, origin);
      this.deps.audit(serverId, action);
    } catch (error) {
      this.startFailed(serverId, origin, error);
    }
  }

  private startFailed(serverId: string, origin: AutoOrigin, error: unknown): void {
    if (this.deps.lifecycle.isClosing) return;
    this.deps.logger.warn(
      { serverId, origin, reason: error instanceof Error ? error.message : String(error) },
      'Automatic start failed',
    );
    const code = (error as { errorCode?: unknown } | null)?.errorCode;
    const server = this.find(serverId);
    if (code === 'SERVER_START_FAILED') {
      // A process launch was tried, so it counts like a crash. With auto-restart off,
      // `handleCrash` reports the failure itself.
      if (server?.autoRestart) {
        this.deps.audit(serverId, 'serverAutoStartFailed', 'start_failed');
      }
      this.handleCrash(serverId);
      return;
    }
    // Gone, or someone else started it meanwhile.
    if (!server || !STARTABLE.includes(server.status)) return;
    this.fail(serverId, (typeof code === 'string' && REFUSAL_REASONS[code]) || 'other');
  }

  private fail(serverId: string, reason: ServerAutoStartReason): void {
    const at = new Date(this.deps.clock()).toISOString();
    this.deps.lifecycle.setAutoStartProblem(serverId, { reason, at });
    this.deps.audit(
      serverId,
      reason === 'gave_up' ? 'serverAutoRestartGaveUp' : 'serverAutoStartFailed',
      reason,
    );
    this.deps.broadcast(SERVER_AUTO_START_FAILED_EVENT, { serverId, reason });
  }
}
