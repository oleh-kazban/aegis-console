import {
  SERVER_PLAYERS_UNAVAILABLE_REASON as REASON,
  SERVER_STATUS,
  type ServerPlayerDto,
  type ServerPlayersUnavailableReason,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';
import { BattlEyeRconClient, parsePlayersResponse } from '@aegis/rcon';

import { errorCodeOf } from '../../utils/log-redaction';
import { rconConnectHost, type RconSession } from '../server/server-lifecycle.service';
import { decryptServerSecrets } from '../server/server-secrets';

import type { PlayerRosterService } from './player-roster.service';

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
  roster?: PlayerRosterService;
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
  inFlight: Promise<PlayerListResult> | null;
  /** The pending login, shared so that overlapping calls never open a second session. */
  login: Promise<LoginOutcome> | null;
}

type LoginOutcome =
  { ok: true; session: PlayerRconSession } | { ok: false; reason: ServerPlayersUnavailableReason };

/** The live list alone; `player-rows` joins it with what is stored. */
export type PlayerListResult =
  | { available: true; queriedAt: string; players: ServerPlayerDto[] }
  | { available: false; reason: ServerPlayersUnavailableReason };

export type PlayerRconCommandOutcome =
  { ok: true; response: string } | { ok: false; reason: ServerPlayersUnavailableReason };

/**
 * Player lists over one held RCON session per running server (DSM-00194, DSM-00166). Requests
 * that overlap share one login and one `players` command; nothing is cached. A session is opened
 * by a page request, a moderation command or the background roster poll. Logs carry the server id and the reason only: replies hold player IPs.
 */
export class PlayerListService {
  private readonly entries = new Map<string, Entry>();
  /** The last logged reason per server, so a repeating failure is logged once. */
  private readonly warned = new Map<string, ServerPlayersUnavailableReason>();
  private readonly rcon: PlayerRconFactory;
  private readonly roster: PlayerRosterService | undefined;
  private readonly logger: PlayerListServiceOptions['logger'];
  private readonly idleMs: number;
  private readonly now: () => number;

  constructor(options: PlayerListServiceOptions) {
    this.rcon = options.rcon ?? (target => new BattlEyeRconClient(target));
    this.roster = options.roster;
    this.logger = options.logger;
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
    this.now = options.now ?? Date.now;
  }

  get(server: Server): Promise<PlayerListResult> {
    const ready = this.prepareEntry(server);
    if (!ready.ok) {
      return Promise.resolve({ available: false, reason: ready.reason });
    }
    const { entry, password } = ready;
    entry.inFlight ??= this.fetch(server, password, entry).finally(() => {
      entry.inFlight = null;
    });
    return entry.inFlight;
  }

  /**
   * Executes a single RCON moderation or reload command (e.g. `kick`, `ban`, `loadBans`) over the
   * server's held RCON session (DSM-00197, DSM-00198, DSM-00199).
   */
  async executeCommand(server: Server, command: string): Promise<PlayerRconCommandOutcome> {
    const ready = this.prepareEntry(server);
    if (!ready.ok) {
      return { ok: false, reason: ready.reason };
    }
    const connected = await this.ensureLoggedIn(server, ready.password, ready.entry);
    if (!connected.ok) {
      return { ok: false, reason: connected.reason };
    }
    const result = await connected.session.command(command);
    if (!result.ok) {
      const reason = result.error === 'timeout' ? REASON.TIMEOUT : REASON.UNREACHABLE;
      this.discard(server.id, ready.entry, connected.session, reason);
      return { ok: false, reason };
    }
    // An unreadable `players` reply is still a failure for the list, so it does not reset the log.
    if (command !== 'players') this.warned.delete(server.id);
    return { ok: true, response: result.response };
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

  private prepareEntry(
    server: Server,
  ):
    | { ok: true; entry: Entry; password: string }
    | { ok: false; reason: ServerPlayersUnavailableReason } {
    if (server.status !== SERVER_STATUS.RUNNING) {
      this.release(server.id);
      return { ok: false, reason: REASON.NOT_RUNNING };
    }
    const secrets = decryptServerSecrets(server);
    if (!secrets.ok) {
      this.unavailable(server.id, REASON.SECRET_UNAVAILABLE);
      return { ok: false, reason: REASON.SECRET_UNAVAILABLE };
    }
    const password = secrets.secrets.rconPassword;
    if (!password) {
      this.unavailable(server.id, REASON.NOT_CONFIGURED);
      return { ok: false, reason: REASON.NOT_CONFIGURED };
    }

    const entry = this.entries.get(server.id) ?? {
      session: null,
      idleTimer: undefined,
      inFlight: null,
      login: null,
    };
    this.entries.set(server.id, entry);
    clearTimeout(entry.idleTimer);
    entry.idleTimer = setTimeout(() => this.release(server.id), this.idleMs);
    entry.idleTimer.unref();

    return { ok: true, entry, password };
  }

  private ensureLoggedIn(server: Server, password: string, entry: Entry): Promise<LoginOutcome> {
    if (entry.session?.isLoggedIn) {
      return Promise.resolve({ ok: true, session: entry.session });
    }
    entry.login ??= this.logIn(server, password, entry).finally(() => {
      entry.login = null;
    });
    return entry.login;
  }

  private async logIn(server: Server, password: string, entry: Entry): Promise<LoginOutcome> {
    void entry.session?.close();
    let session: PlayerRconSession;
    try {
      session = this.rcon({
        host: rconConnectHost(server.rconIp),
        port: server.rconPort,
        password,
        keepAliveMs: KEEP_ALIVE_MS,
      });
    } catch {
      // The client refuses a legacy password that is not printable ASCII.
      this.unavailable(server.id, REASON.NOT_CONFIGURED);
      return { ok: false, reason: REASON.NOT_CONFIGURED };
    }
    // Stored before the await, so that `release` can always close it.
    entry.session = session;
    const login = await session.login();
    if (!login.ok) {
      const reason = login.error === 'login_failed' ? REASON.LOGIN_FAILED : login.error;
      this.discard(server.id, entry, session, reason);
      return { ok: false, reason };
    }
    return { ok: true, session };
  }

  private async fetch(server: Server, password: string, entry: Entry): Promise<PlayerListResult> {
    const connected = await this.ensureLoggedIn(server, password, entry);
    if (!connected.ok) {
      return { available: false, reason: connected.reason };
    }

    const result = await connected.session.command('players');
    if (!result.ok) {
      const reason = result.error === 'timeout' ? REASON.TIMEOUT : REASON.UNREACHABLE;
      return this.discard(server.id, entry, connected.session, reason);
    }
    const players = parsePlayersResponse(result.response);
    if (!players) {
      return this.unavailable(server.id, REASON.BAD_RESPONSE);
    }
    this.warned.delete(server.id);
    const nowDate = new Date(this.now());
    // A failed write must not fail the list, and its error must not travel on (NFR-2).
    try {
      this.roster?.record(
        server.id,
        players.flatMap(({ guid, name, ip }) =>
          guid ? [{ guid, name, ip, steam64: null, seenAt: nowDate }] : [],
        ),
      );
    } catch (err) {
      const reason = errorCodeOf(err);
      this.logger.warn({ serverId: server.id, reason }, 'Seen players could not be stored');
    }
    return { available: true, queriedAt: nowDate.toISOString(), players };
  }

  private discard(
    serverId: string,
    entry: Entry,
    session: PlayerRconSession,
    reason: ServerPlayersUnavailableReason,
  ): PlayerListResult {
    void session.close();
    // A newer session may already be in place; dropping it would leave it open and unreachable.
    if (entry.session === session) entry.session = null;
    return this.unavailable(serverId, reason);
  }

  private unavailable(serverId: string, reason: ServerPlayersUnavailableReason): PlayerListResult {
    if (this.warned.get(serverId) !== reason) {
      this.warned.set(serverId, reason);
      this.logger.warn({ serverId, reason }, 'Player list is unavailable');
    }
    return { available: false, reason };
  }
}
