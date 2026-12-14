import type { RconCommandResult, RconLoginResult } from '@aegis/rcon';

import type { PlayerRconFactory, PlayerRconSession } from '../player-list.service';

// `players` replies: ASSUMED, NOT CAPTURED from a real DayZ server. Documentation IPs, made-up names.
const playersReply = (rows: string[], count = rows.length) =>
  [
    'Players on server:',
    '[#] [IP Address]:[Port] [Ping] [GUID] [Name]',
    '--------------------------------------------------',
    ...rows,
    `(${count} players in total)`,
  ].join('\n');

export const PLAYERS_REPLY = playersReply([
  '0 192.0.2.10:2304 32 0123456789abcdef0123456789abcdef(OK) Survivor One',
  '1 198.51.100.7:2304 -1 - Waiting Room (Lobby)',
]);
export const PARSED_PLAYERS = [
  {
    slot: 0,
    name: 'Survivor One',
    guid: '0123456789abcdef0123456789abcdef',
    ip: '192.0.2.10',
    ping: 32,
    lobby: false,
  },
  { slot: 1, name: 'Waiting Room', guid: null, ip: '198.51.100.7', ping: null, lobby: true },
];
export const EMPTY_REPLY = playersReply([]);
export const MISCOUNTED_REPLY = playersReply([], 2);

export type PlayerTarget = Parameters<PlayerRconFactory>[0];

export interface FakeSession {
  readonly target: PlayerTarget;
  logins: number;
  readonly commands: string[];
  closed: boolean;
  /** The connection dropped: what a failed keep-alive or a socket error leaves behind. */
  lose: () => void;
}

/** Scriptable held RCON sessions for the player list, with a record of every call. */
export class FakePlayerRcon {
  readonly sessions: FakeSession[] = [];
  loginResult: RconLoginResult = { ok: true };
  commandResult: (
    target: PlayerTarget,
    command: string,
  ) => RconCommandResult | Promise<RconCommandResult> = () => ({ ok: true, response: '' });
  /** When set, logins wait for it (or for `close`). */
  loginGate: Promise<void> | null = null;

  readonly factory: PlayerRconFactory = target => {
    let loggedIn = false;
    let abort: () => void = () => undefined;
    const record: FakeSession = {
      target,
      logins: 0,
      commands: [],
      closed: false,
      lose: () => {
        loggedIn = false;
      },
    };
    this.sessions.push(record);
    const session: PlayerRconSession = {
      get isLoggedIn() {
        return loggedIn;
      },
      login: async () => {
        record.logins += 1;
        if (this.loginGate) {
          const aborted = new Promise<void>(resolve => {
            abort = resolve;
          });
          await Promise.race([this.loginGate, aborted]);
        }
        if (record.closed) {
          return { ok: false, error: 'unreachable', message: 'closed' };
        }
        loggedIn = this.loginResult.ok;
        return this.loginResult;
      },
      command: async text => {
        record.commands.push(text);
        return this.commandResult(target, text);
      },
      close: async () => {
        record.closed = true;
        loggedIn = false;
        abort();
      },
    };
    return session;
  };

  get logins(): number {
    return this.sessions.reduce((sum, s) => sum + s.logins, 0);
  }

  get commands(): string[] {
    return this.sessions.flatMap(s => s.commands);
  }

  get open(): number {
    return this.sessions.filter(s => !s.closed).length;
  }
}
