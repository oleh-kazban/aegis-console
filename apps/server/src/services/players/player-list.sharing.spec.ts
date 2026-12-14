import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Server } from '@aegis/database';
import type { RconCommandResult } from '@aegis/rcon';

import { FakePlayerRcon, PLAYERS_REPLY } from './__fixtures__/fake-player-rcon';
import { failedWrite } from './__fixtures__/rpt';
import { PlayerListService } from './player-list.service';
import type { PlayerRosterService } from './player-roster.service';

const NOW = Date.parse('2026-12-12T10:00:00.000Z');

const server = (overrides: Partial<Server> = {}) =>
  ({
    id: 'server-a',
    status: 'running',
    rconIp: '127.0.0.1',
    rconPort: 2310,
    rconPassword: 'Rcon!Pass_42',
    rconPasswordEncrypted: null,
    ...overrides,
  }) as Server;

let rcon: FakePlayerRcon;
let warn: ReturnType<typeof vi.fn<(details: object, message: string) => void>>;
let record: ReturnType<typeof vi.fn<PlayerRosterService['record']>>;
let service: PlayerListService;

beforeEach(() => {
  rcon = new FakePlayerRcon();
  rcon.commandResult = () => ({ ok: true, response: PLAYERS_REPLY });
  warn = vi.fn();
  record = vi.fn();
  service = new PlayerListService({
    rcon: rcon.factory,
    roster: { record } as unknown as PlayerRosterService,
    logger: { warn },
    now: () => NOW,
  });
});

afterEach(() => service.close());

describe('PlayerListService recording', () => {
  it('records the players that have a GUID, with their IP and the answer time', async () => {
    await service.get(server());

    expect(record.mock.calls).toEqual([
      [
        'server-a',
        [
          {
            guid: '0123456789abcdef0123456789abcdef',
            name: 'Survivor One',
            ip: '192.0.2.10',
            steam64: null,
            seenAt: new Date(NOW),
          },
        ],
      ],
    ]);
  });

  it('still answers the list when the write fails, and logs its code only', async () => {
    record.mockImplementation(() => {
      throw failedWrite();
    });

    await expect(service.get(server())).resolves.toMatchObject({ available: true });

    expect(warn.mock.calls).toEqual([
      [{ serverId: 'server-a', reason: 'SQLITE_BUSY' }, expect.any(String)],
    ]);
    expect(warn.mock.calls[0]?.[1]).not.toMatch(/Survivor|192\.0\.2\.10/);
  });
});

describe('PlayerListService commands share the held session', () => {
  it('logs in once for a list and a command that overlap', async () => {
    const [list, command] = await Promise.all([
      service.get(server()),
      service.executeCommand(server(), 'loadBans'),
    ]);

    expect(list.available).toBe(true);
    expect(command.ok).toBe(true);
    expect(rcon.sessions).toHaveLength(1);
    expect(rcon.logins).toBe(1);
  });

  it('leaves no session behind when overlapping calls fail to log in', async () => {
    rcon.loginResult = { ok: false, error: 'unreachable', message: 'x' };

    await Promise.all([service.get(server()), service.executeCommand(server(), 'loadBans')]);

    expect(rcon.sessions).toHaveLength(1);
    expect(rcon.open).toBe(0);
  });

  it('keeps a newer session when an older command fails late', async () => {
    let fail: (result: RconCommandResult) => void = vi.fn();
    rcon.commandResult = () => new Promise<RconCommandResult>(resolve => (fail = resolve));
    const older = service.executeCommand(server(), 'kick 0');
    await vi.waitFor(() => expect(rcon.commands).toHaveLength(1));
    rcon.sessions[0]?.lose();
    rcon.commandResult = () => ({ ok: true, response: '' });
    await service.executeCommand(server(), 'loadBans');

    fail({ ok: false, error: 'timeout', message: 'x' });
    await expect(older).resolves.toEqual({ ok: false, reason: 'timeout' });
    await service.executeCommand(server(), 'loadBans');

    expect(rcon.sessions).toHaveLength(2);
    expect(rcon.open).toBe(1);
  });

  it.each([
    ['a server that is not running', { status: 'stopped' }, 'not-running'],
    ['no password', { rconPassword: '' }, 'not-configured'],
  ] as const)('refuses a command for %s', async (_label, overrides, reason) => {
    await expect(service.executeCommand(server(overrides), 'loadBans')).resolves.toEqual({
      ok: false,
      reason,
    });
    expect(rcon.sessions).toHaveLength(0);
  });

  it.each([
    ['timeout', 'timeout'],
    ['connection_lost', 'unreachable'],
  ] as const)('drops the session after a command ends in %s', async (error, reason) => {
    rcon.commandResult = () => ({ ok: false, error, message: 'x' });

    await expect(service.executeCommand(server(), 'loadBans')).resolves.toEqual({
      ok: false,
      reason,
    });
    expect(rcon.open).toBe(0);
  });
});

describe('PlayerListService warnings', () => {
  const unconfigured = () => service.get(server({ rconPassword: '' }));

  it('logs a repeating reason once', async () => {
    await unconfigured();
    await unconfigured();

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('logs again when the reason changes', async () => {
    await unconfigured();
    rcon.loginResult = { ok: false, error: 'login_failed', message: 'x' };
    await service.get(server());

    expect(warn.mock.calls.map(([details]) => details)).toEqual([
      { serverId: 'server-a', reason: 'not-configured' },
      { serverId: 'server-a', reason: 'login-failed' },
    ]);
  });

  it.each([
    ['a list', () => service.get(server())],
    ['a command', () => service.executeCommand(server(), 'loadBans')],
  ])('logs the reason again after %s succeeded', async (_label, succeed) => {
    await unconfigured();
    await succeed();
    await unconfigured();

    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('keeps an unreadable list logged once, although its command succeeded', async () => {
    rcon.commandResult = () => ({ ok: true, response: 'junk' });

    await service.get(server());
    await service.executeCommand(server(), 'players');
    await service.get(server());

    expect(warn).toHaveBeenCalledTimes(1);
  });
});
