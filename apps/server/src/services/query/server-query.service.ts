import {
  SERVER_QUERY_UNAVAILABLE_REASON,
  SERVER_STATUS,
  type ServerQueryDto,
  type ServerQueryUnavailableReason,
  type ServerStatus,
} from '@aegis/api-contracts';

import { type A2sErrorCode, type A2sInfo, A2sQueryError } from './a2s-info';
import { queryA2sInfo } from './a2s-info.client';

export type A2sQueryFn = (options: { host: string; port: number }) => Promise<A2sInfo>;

export interface ServerQueryServiceOptions {
  query?: A2sQueryFn;
  now?: () => number;
  /** How long an answer, or a failure, is reused. @default 5000 */
  ttlMs?: number;
}

const DEFAULT_TTL_MS = 5000;
// The game server runs on this machine.
const QUERY_HOST = '127.0.0.1';

const REASON_BY_CODE: Record<A2sErrorCode, ServerQueryUnavailableReason> = {
  TIMEOUT: SERVER_QUERY_UNAVAILABLE_REASON.TIMEOUT,
  UNREACHABLE: SERVER_QUERY_UNAVAILABLE_REASON.UNREACHABLE,
  BAD_RESPONSE: SERVER_QUERY_UNAVAILABLE_REASON.BAD_RESPONSE,
};

interface CacheEntry {
  port: number;
  expiresAt: number;
  result: Promise<ServerQueryDto>;
}

/**
 * Live A2S info of a running server (DSM-00190). Answers and failures are reused for a few
 * seconds, and callers that arrive while a query is in flight share it, so a busy dashboard
 * cannot flood the game server's query port.
 */
export class ServerQueryService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly query: A2sQueryFn;
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(options: ServerQueryServiceOptions = {}) {
    this.query = options.query ?? queryA2sInfo;
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  }

  get(server: { id: string; status: ServerStatus; queryPort: number }): Promise<ServerQueryDto> {
    if (server.status !== SERVER_STATUS.RUNNING) {
      this.cache.delete(server.id);
      return Promise.resolve({
        available: false,
        reason: SERVER_QUERY_UNAVAILABLE_REASON.NOT_RUNNING,
      });
    }

    const cached = this.cache.get(server.id);
    if (cached && cached.port === server.queryPort && cached.expiresAt > this.now()) {
      return cached.result;
    }
    this.sweepExpired();
    const result = this.fetch(server.queryPort);
    this.cache.set(server.id, {
      port: server.queryPort,
      expiresAt: this.now() + this.ttlMs,
      result,
    });
    // An unexpected error is not an answer about the server: the next caller tries again.
    result.catch(() => {
      if (this.cache.get(server.id)?.result === result) this.cache.delete(server.id);
    });
    return result;
  }

  /** Drops expired entries, so servers that were deleted or never polled again do not pile up. */
  private sweepExpired(): void {
    const now = this.now();
    for (const [id, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(id);
    }
  }

  private async fetch(port: number): Promise<ServerQueryDto> {
    try {
      const info = await this.query({ host: QUERY_HOST, port });
      return { available: true, info, queriedAt: new Date(this.now()).toISOString() };
    } catch (error) {
      if (error instanceof A2sQueryError) {
        return { available: false, reason: REASON_BY_CODE[error.code] };
      }
      throw error;
    }
  }
}
