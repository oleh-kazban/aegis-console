import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Server } from '@aegis/database';

import {
  EMPTY_REPLY,
  FakePlayerRcon,
  MISCOUNTED_REPLY,
  PARSED_PLAYERS,
  PLAYERS_REPLY,
} from './__fixtures__/fake-player-rcon';
import { PlayerListService } from './player-list.service';

const PASSWORD = 'Rcon!Pass_42';
const BROKEN_CIPHERTEXT = ['not', 'a', 'ciphertext'].join('-');
const NOW = Date.parse('2026-12-12T10:00:00.000Z');
const IDLE_MS = 300_000;

const server = (overrides: Partial<Server> = {}) =>
  ({
    id: 'server-a',
    status: 'running',
    rconIp: '127.0.0.1',
    rconPort: 2310,
    rconPassword: PASSWORD,
    rconPasswordEncrypted: null,
    ...overrides,
  }) as Server;

let rcon: FakePlayerRcon;
let warn: ReturnType<typeof vi.fn<(details: object, message: string) => void>>;
let service: PlayerListService;

beforeEach(() => {
  vi.useFakeTimers();
  rcon = new FakePlayerRcon();
  rcon.commandResult = () => ({ ok: true, response: PLAYERS_REPLY });
  warn = vi.fn();
  service = new PlayerListService({ rcon: rcon.factory, logger: { warn }, now: () => NOW });
});

afterEach(() => {
  service.close();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('PlayerListService list', () => {
  it('returns every player of a running server with the time of the answer', async () => {
    await expect(service.get(server())).resolves.toEqual({
      available: true,
      queriedAt: '2026-12-12T10:00:00.000Z',
      players: PARSED_PLAYERS,
    });
    expect(rcon.commands).toEqual(['players']);
    expect(rcon.sessions[0]?.target).toMatchObject({
      host: '127.0.0.1',
      port: 2310,
      password: PASSWORD,
    });
    expect(rcon.sessions[0]?.target.keepAliveMs).toBeGreaterThan(0);
    expect(rcon.sessions[0]?.target.keepAliveMs).toBeLessThanOrEqual(45_000);
  });

  it('connects to the local address when RCON listens on all interfaces', async () => {
    await service.get(server({ rconIp: '0.0.0.0' }));
    expect(rcon.sessions[0]?.target.host).toBe('127.0.0.1');
  });

  it('returns an empty list only for a recognised reply with zero players', async () => {
    rcon.commandResult = () => ({ ok: true, response: EMPTY_REPLY });
    await expect(service.get(server())).resolves.toMatchObject({ available: true, players: [] });
  });

  it.each([
    ['empty text', ''],
    ['an unknown text', 'Unknown command'],
    ['a wrong footer count', MISCOUNTED_REPLY],
  ])('answers bad-response, with no list, for %s', async (_label, response) => {
    rcon.commandResult = () => ({ ok: true, response });
    await expect(service.get(server())).resolves.toEqual({
      available: false,
      reason: 'bad-response',
    });
  });

  it('keeps the healthy session after a reply it cannot read', async () => {
    rcon.commandResult = () => ({ ok: true, response: 'Unknown command' });
    await service.get(server());
    await service.get(server());
    expect(rcon.logins).toBe(1);
    expect(rcon.open).toBe(1);
  });
});

describe('PlayerListService unavailable states', () => {
  it.each(['stopped', 'starting', 'stopping', 'failed'] as const)(
    'answers not-running and sends no RCON traffic while the server is %s',
    async status => {
      await expect(service.get(server({ status }))).resolves.toEqual({
        available: false,
        reason: 'not-running',
      });
      expect(rcon.sessions).toHaveLength(0);
    },
  );

  it.each([null, ''])('answers not-configured for the password %j', async rconPassword => {
    await expect(service.get(server({ rconPassword }))).resolves.toEqual({
      available: false,
      reason: 'not-configured',
    });
    expect(rcon.sessions).toHaveLength(0);
  });

  it('answers not-configured for a legacy password the RCON client refuses', async () => {
    const real = new PlayerListService({ logger: { warn } });
    await expect(real.get(server({ rconPassword: 'pässword' }))).resolves.toEqual({
      available: false,
      reason: 'not-configured',
    });
    real.close();
  });

  it('answers secret-unavailable when the stored password cannot be decrypted', async () => {
    vi.stubEnv('DSM_VAULT_KEY', 'player-list-spec-vault-key-123');
    await expect(
      service.get(server({ rconPassword: null, rconPasswordEncrypted: BROKEN_CIPHERTEXT })),
    ).resolves.toEqual({ available: false, reason: 'secret-unavailable' });
    expect(rcon.sessions).toHaveLength(0);
  });

  it.each([
    ['login_failed', 'login-failed'],
    ['timeout', 'timeout'],
    ['unreachable', 'unreachable'],
  ] as const)('answers for a login that ends in %s with %s', async (error, reason) => {
    rcon.loginResult = { ok: false, error, message: 'x' };
    await expect(service.get(server())).resolves.toEqual({
      available: false,
      reason,
    });
    expect(rcon.commands).toEqual([]);
    expect(rcon.open).toBe(0);
  });

  it.each([
    ['timeout', 'timeout'],
    ['connection_lost', 'unreachable'],
  ] as const)('discards the session when the command ends in %s', async (error, reason) => {
    rcon.commandResult = () => ({ ok: false, error, message: 'x' });
    await expect(service.get(server())).resolves.toEqual({
      available: false,
      reason,
    });
    expect(rcon.open).toBe(0);
    // No retry inside the request.
    expect(rcon.commands).toEqual(['players']);
  });

  it('logs only the server id and the reason', async () => {
    rcon.commandResult = () => ({ ok: true, response: `junk 192.0.2.10 ${PASSWORD}` });
    await service.get(server());
    expect(warn.mock.calls).toEqual([
      [{ serverId: 'server-a', reason: 'bad-response' }, expect.any(String)],
    ]);
    expect(warn.mock.calls[0]?.[1]).not.toMatch(/192\.0\.2\.10|Rcon!Pass_42|junk/);
  });
});

describe('PlayerListService one session per server', () => {
  it('shares one login and one command between overlapping requests', async () => {
    const answers = await Promise.all([1, 2, 3].map(() => service.get(server())));

    expect(rcon.logins).toBe(1);
    expect(rcon.commands).toEqual(['players']);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('sends a fresh command on the same session for each later request', async () => {
    await service.get(server());
    rcon.commandResult = () => ({ ok: true, response: EMPTY_REPLY });

    await expect(service.get(server())).resolves.toMatchObject({ players: [] });
    expect(rcon.logins).toBe(1);
    expect(rcon.commands).toEqual(['players', 'players']);
  });

  it('keeps two servers apart', async () => {
    rcon.commandResult = target => ({
      ok: true,
      response: target.port === 2310 ? PLAYERS_REPLY : EMPTY_REPLY,
    });

    const [a, b] = await Promise.all([
      service.get(server()),
      service.get(server({ id: 'server-b', rconPort: 2410 })),
    ]);

    expect(rcon.sessions).toHaveLength(2);
    expect(a).toMatchObject({ players: PARSED_PLAYERS });
    expect(b).toMatchObject({ players: [] });
  });
});

describe('PlayerListService loss and recovery', () => {
  it('logs in again on the next request after the session was lost', async () => {
    await service.get(server());
    rcon.sessions[0]?.lose();

    await expect(service.get(server())).resolves.toMatchObject({ available: true });
    expect(rcon.sessions).toHaveLength(2);
    expect(rcon.sessions[0]?.closed).toBe(true);
  });

  it('logs in again after a failed command and returns the list once BattlEye answers', async () => {
    rcon.commandResult = () => ({ ok: false, error: 'timeout', message: 'x' });
    await service.get(server());
    rcon.commandResult = () => ({ ok: true, response: PLAYERS_REPLY });

    await expect(service.get(server())).resolves.toMatchObject({ available: true });
    expect(rcon.logins).toBe(2);
  });

  it('does not reconnect without a request', async () => {
    rcon.loginResult = { ok: false, error: 'unreachable', message: 'x' };
    await service.get(server());
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(rcon.logins).toBe(1);
  });
});

describe('PlayerListService release', () => {
  it('closes the session after 5 minutes without a request', async () => {
    await service.get(server());

    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(rcon.open).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(rcon.open).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('counts the 5 minutes from the latest request', async () => {
    await service.get(server());
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    await service.get(server());
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);

    expect(rcon.open).toBe(1);
    expect(rcon.logins).toBe(1);
  });

  it('closes a released session and logs in next time with the current settings', async () => {
    await service.get(server());

    service.release('server-a');
    expect(rcon.open).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    await service.get(server({ rconPort: 2999, rconPassword: 'Other!Pass_1' }));

    expect(rcon.sessions[1]?.target).toMatchObject({ port: 2999, password: 'Other!Pass_1' });
  });

  it('releases the session of a server that is no longer running', async () => {
    await service.get(server());
    await service.get(server({ status: 'stopping' }));
    expect(rcon.open).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases every session on close', async () => {
    await service.get(server());
    await service.get(server({ id: 'server-b' }));

    service.close();

    expect(rcon.open).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes a session released during its login and sends no command on it', async () => {
    rcon.loginGate = new Promise(() => undefined);
    const pending = service.get(server());

    service.release('server-a');

    await expect(pending).resolves.toMatchObject({ available: false });
    expect(rcon.open).toBe(0);
    expect(rcon.commands).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
