import { eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';

import type { LogCleanupTrigger } from '@aegis/api-contracts';
import { type DatabaseInstance, type Server, servers } from '@aegis/database';

import { resolveProfileDirectory } from '../server/battleye-config.service';

import { LogCleanupInProgressError, type ServerLogCleanupService } from './server-log-cleanup';
import { getLogRetentionPolicy } from './server-log-retention.repo';

export const LOG_CLEANUP_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
export const LOG_CLEANUP_DAILY_CADENCE_MS = 24 * 60 * 60 * 1000; // 24 hours

export type LogCleanupLogger = Pick<FastifyBaseLogger, 'info' | 'warn'>;

export interface ServerLogCleanupSchedulerOptions {
  db: DatabaseInstance['db'];
  cleanup: ServerLogCleanupService;
  checkIntervalMs?: number;
  dailyCadenceMs?: number;
  clock?: () => number;
  logger?: LogCleanupLogger;
}

/**
 * Automates DayZ log cleanup on server stop (including the stop→start window of restarts) and via
 * a lightweight periodic background sweep using the persisted `lastRunAt` timestamp (DSM-00386).
 */
export class ServerLogCleanupScheduler {
  private readonly checkIntervalMs: number;
  private readonly dailyCadenceMs: number;
  private readonly clock: () => number;
  private timer: NodeJS.Timeout | null = null;
  private sweepRunning = false;

  constructor(private readonly options: ServerLogCleanupSchedulerOptions) {
    this.checkIntervalMs = options.checkIntervalMs ?? LOG_CLEANUP_CHECK_INTERVAL_MS;
    this.dailyCadenceMs = options.dailyCadenceMs ?? LOG_CLEANUP_DAILY_CADENCE_MS;
    this.clock = options.clock ?? Date.now;
  }

  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      this.runDailySweep().catch((err: unknown) => {
        this.options.logger?.warn({ err }, 'Daily log cleanup sweep failed');
      });
    }, this.checkIntervalMs);
    this.timer.unref();
  }

  close(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Triggered after a server transitions to `stopped` (and before `start` during a restart). */
  async handleServerStopped(serverId: string): Promise<void> {
    const server = this.options.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server) {
      return;
    }
    const policy = getLogRetentionPolicy(this.options.db, server.id);
    if (!policy.enabled || !policy.runOnStop || this.options.cleanup.isRunning(server.id)) {
      return;
    }
    const profilesDir = this.resolveProfileDir(server, 'on_stop');
    if (!profilesDir) {
      return;
    }

    try {
      const summary = await this.options.cleanup.run(
        { id: server.id, status: 'stopped' },
        profilesDir,
        'on_stop',
        new Date(this.clock()),
      );
      if (summary.errors.length > 0) {
        this.options.logger?.warn(
          { serverId: server.id, errors: summary.errors },
          'Post-stop log cleanup completed with errors',
        );
      } else if (
        summary.archivedFiles > 0 ||
        summary.deletedLogs > 0 ||
        summary.deletedDumps > 0 ||
        summary.deletedArchives > 0
      ) {
        this.options.logger?.info(
          {
            serverId: server.id,
            archivedFiles: summary.archivedFiles,
            deletedLogs: summary.deletedLogs,
            deletedDumps: summary.deletedDumps,
            deletedArchives: summary.deletedArchives,
            reclaimedBytes: summary.reclaimedBytes,
          },
          'Post-stop log cleanup completed',
        );
      }
    } catch (err) {
      if (err instanceof LogCleanupInProgressError) {
        return;
      }
      this.options.logger?.warn({ serverId: server.id, err }, 'Post-stop log cleanup failed');
    }
  }

  /** Sweeps all servers with `enabled` and `dailySweepEnabled` whose last run is older than 24h. */
  async runDailySweep(): Promise<void> {
    if (this.sweepRunning) {
      return;
    }
    this.sweepRunning = true;
    try {
      const nowMs = this.clock();
      for (const { id } of this.options.db.select({ id: servers.id }).from(servers).all()) {
        try {
          await this.sweepServer(id, nowMs);
        } catch (err) {
          if (!(err instanceof LogCleanupInProgressError)) {
            this.options.logger?.warn(
              { serverId: id, err },
              'Daily log cleanup sweep failed for server',
            );
          }
        }
      }
    } finally {
      this.sweepRunning = false;
    }
  }

  private async sweepServer(serverId: string, nowMs: number): Promise<void> {
    // Read here, not before the loop: earlier runs take time and the status may have changed.
    const server = this.options.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server || this.options.cleanup.isRunning(serverId)) {
      return;
    }
    const policy = getLogRetentionPolicy(this.options.db, serverId);
    if (!policy.enabled || !policy.dailySweepEnabled || this.ranRecently(policy.lastRunAt, nowMs)) {
      return;
    }
    const profilesDir = this.resolveProfileDir(server, 'daily_sweep');
    if (!profilesDir) {
      return;
    }
    const summary = await this.options.cleanup.run(
      server,
      profilesDir,
      'daily_sweep',
      new Date(nowMs),
    );
    if (summary.errors.length > 0) {
      this.options.logger?.warn(
        { serverId, errors: summary.errors },
        'Daily log cleanup sweep completed with errors',
      );
    }
  }

  private ranRecently(lastRunAt: string | null, nowMs: number): boolean {
    return lastRunAt !== null && nowMs - Date.parse(lastRunAt) < this.dailyCadenceMs;
  }

  private resolveProfileDir(server: Server, trigger: LogCleanupTrigger): string | null {
    try {
      return resolveProfileDirectory(server);
    } catch (err) {
      this.options.logger?.warn(
        { serverId: server.id, err },
        'Skipping automated log cleanup: failed to resolve profiles directory',
      );
      this.options.cleanup.recordFailure(server.id, trigger, err, new Date(this.clock()));
      return null;
    }
  }
}
