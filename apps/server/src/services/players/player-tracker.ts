import { SERVER_STATUS } from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import { errorCodeOf } from '../../utils/log-redaction';

import { PLAYER_RETENTION_MS } from './player-roster.service';

const DEFAULT_INTERVAL_MS = 15_000;
const TICKS_PER_POLL = 4;
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface PlayerTrackerOptions {
  listServers: () => Server[];
  getServer: (id: string) => Server | undefined;
  /** Asks a running server for its players over RCON; the answer is recorded by the callee. */
  poll: (server: Server) => Promise<unknown>;
  reader: { scan: (server: Server) => Promise<void>; stop: () => void };
  roster: { prune: (before: Date) => void };
  logger: { warn: (details: object, message: string) => void };
  now?: () => number;
  intervalMs?: number;
}

/**
 * Records players without an open page: reads every server's logs each tick, polls running
 * servers over RCON every 4th tick and applies the retention period once a day.
 */
export class PlayerTracker {
  private readonly options: PlayerTrackerOptions;
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;
  private stopped = false;
  private ticks = 0;
  private prunedAt = Number.NEGATIVE_INFINITY;

  constructor(options: PlayerTrackerOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, this.options.intervalMs ?? DEFAULT_INTERVAL_MS);
    this.timer.unref();
    void this.tick();
  }

  /** One round; public for tests. A call during a running round joins it. */
  tick(): Promise<void> {
    if (this.stopped) {
      return Promise.resolve();
    }
    this.running ??= this.runTick().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Resolves when the running round has ended, so nothing writes after the database closes. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.options.reader.stop();
    await this.running;
  }

  private async runTick(): Promise<void> {
    const { listServers, reader, roster, logger } = this.options;
    const pollDue = this.ticks > 0 && this.ticks % TICKS_PER_POLL === 0;
    this.ticks += 1;
    try {
      if (this.now() - this.prunedAt >= PRUNE_INTERVAL_MS) {
        roster.prune(new Date(this.now() - PLAYER_RETENTION_MS));
        this.prunedAt = this.now();
      }
      const servers = listServers();
      for (const server of servers) {
        if (this.stopped) return;
        await reader.scan(server);
      }
      if (pollDue) {
        for (const server of servers) {
          if (this.stopped) return;
          await this.pollIfRunning(server.id);
        }
      }
    } catch (err) {
      logger.warn({ reason: errorCodeOf(err) }, 'Player tracking round failed');
    }
  }

  /** Re-read just before polling: a server stopped meanwhile must not get a new session. */
  private async pollIfRunning(serverId: string): Promise<void> {
    const server = this.options.getServer(serverId);
    if (server?.status !== SERVER_STATUS.RUNNING) {
      return;
    }
    try {
      await this.options.poll(server);
    } catch (err) {
      const reason = errorCodeOf(err);
      this.options.logger.warn({ serverId, reason }, 'Background player roster poll failed');
    }
  }
}
