import {
  SERVER_PLAYERS_UNAVAILABLE_REASON as REASON,
  SERVER_STATUS,
  type ServerPlayersDto,
  type ServerPlayersUnavailableReason,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';
import { BattlEyeRconClient, parsePlayersResponse } from '@aegis/rcon';

import { rconConnectHost, type RconSession } from '../server/server-lifecycle.service';
import { decryptServerSecrets } from '../server/server-secrets';

/** An RCON session that is kept open and can say whether it was lost. */
export type PlayerRconSession = RconSession & { readonly isLoggedIn: boolean };

export type PlayerRconFactory = (target: {
  host: string;
  port: number;
  password: string;
  keepAliveMs: number;
}) => PlayerRconSession;

export interface PlayerListServiceOptions {
  rcon?: PlayerRconFactory;
  logger: { warn: (details: object, message: string) => void };
  /** How long a session is held after the last request. @default 300000 */
  idleMs?: number;
  now?: () => number;
}

const KEEP_ALIVE_MS = 30_000;
const DEFAULT_IDLE_MS = 300_000;

interface Entry {
  session: PlayerRconSession | null;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
  inFlight: Promise<ServerPlayersDto> | null;
}

/**
 * Player lists over one held RCON session per running server (DSM-00194, DSM-00166). Requests
 * that overlap share one `players` command; nothing is cached and nothing reconnects without a
 * request. Logs carry the server id and the reason only: replies hold player IPs.
 */
export class PlayerListService {
  private readonly entries = new Map<string, Entry>();
  private readonly rcon: PlayerRconFactory;
  private readonly logger: PlayerListServiceOptions['logger'];
  private readonly idleMs: number;
  private readonly now: () => number;

  constructor(options: PlayerListServiceOptions) {
    this.rcon = options.rcon ?? (target => new BattlEyeRconClient(target));
    this.logger = options.logger;
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
    this.now = options.now ?? Date.now;
  }

  get(server: Server): Promise<ServerPlayersDto> {
    if (server.status !== SERVER_STATUS.RUNNING) {
      this.release(server.id);
      return Promise.resolve({ available: false, reason: REASON.NOT_RUNNING });
    }
    const secrets = decryptServerSecrets(server);
    if (!secrets.ok) {
      return Promise.resolve(this.unavailable(server.id, REASON.SECRET_UNAVAILABLE));
    }
    const password = secrets.secrets.rconPassword;
    if (!password) {
      return Promise.resolve(this.unavailable(server.id, REASON.NOT_CONFIGURED));
    }

    const entry = this.entries.get(server.id) ?? {
      session: null,
      idleTimer: undefined,
      inFlight: null,
    };
    this.entries.set(server.id, entry);
    clearTimeout(entry.idleTimer);
    entry.idleTimer = setTimeout(() => this.release(server.id), this.idleMs);
    entry.idleTimer.unref();

    entry.inFlight ??= this.fetch(server, password, entry).finally(() => {
      entry.inFlight = null;
    });
    return entry.inFlight;
  }

  /** Closes the server's session, if any. The next request logs in with the current settings. */
  release(serverId: string): void {
    const entry = this.entries.get(serverId);
    if (!entry) return;
    this.entries.delete(serverId);
    clearTimeout(entry.idleTimer);
    void entry.session?.close();
  }

  close(): void {
    for (const serverId of [...this.entries.keys()]) {
      this.release(serverId);
    }
  }

  private async fetch(server: Server, password: string, entry: Entry): Promise<ServerPlayersDto> {
    let session = entry.session;
    if (!session?.isLoggedIn) {
      void session?.close();
      try {
        session = this.rcon({
          host: rconConnectHost(server.rconIp),
          port: server.rconPort,
          password,
          keepAliveMs: KEEP_ALIVE_MS,
        });
      } catch {
        // The client refuses a legacy password that is not printable ASCII.
        return this.unavailable(server.id, REASON.NOT_CONFIGURED);
      }
      // Stored before the await, so that `release` can always close it.
      entry.session = session;
      const login = await session.login();
      if (!login.ok) {
        const reason = login.error === 'login_failed' ? REASON.LOGIN_FAILED : login.error;
        return this.discard(server.id, entry, session, reason);
      }
    }

    const result = await session.command('players');
    if (!result.ok) {
      const reason = result.error === 'timeout' ? REASON.TIMEOUT : REASON.UNREACHABLE;
      return this.discard(server.id, entry, session, reason);
    }
    const players = parsePlayersResponse(result.response);
    if (!players) {
      return this.unavailable(server.id, REASON.BAD_RESPONSE);
    }
    return { available: true, queriedAt: new Date(this.now()).toISOString(), players };
  }

  private discard(
    serverId: string,
    entry: Entry,
    session: PlayerRconSession,
    reason: ServerPlayersUnavailableReason,
  ): ServerPlayersDto {
    void session.close();
    entry.session = null;
    return this.unavailable(serverId, reason);
  }

  private unavailable(serverId: string, reason: ServerPlayersUnavailableReason): ServerPlayersDto {
    this.logger.warn({ serverId, reason }, 'Player list is unavailable');
    return { available: false, reason };
  }
}
