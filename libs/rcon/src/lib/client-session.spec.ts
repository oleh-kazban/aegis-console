import type dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeBattlEyeServer } from './__fixtures__/fake-battleye-server';
// Assumed, not captured from a real DayZ server.
import { PARSED_PLAYERS, PLAYERS_REPLY } from './__fixtures__/players-replies';
import { BattlEyeRconClient, type BattlEyeRconClientOptions } from './client';
import { decodePacket, encodePacket, PACKET_TYPE } from './packet';
import { parsePlayersResponse } from './players';

const PASSWORD = 'Rcon!Pass_42';
const KEEP_ALIVE_MS = 30_000;

/** The UDP socket is the process boundary: with it faked, the clock can be faked too. */
class FakeSocket extends EventEmitter {
  readonly sent: Buffer[] = [];
  closed = false;
  /** Answer every command at once, and note when it was sent. */
  autoAnswer = false;
  readonly commandTimes: number[] = [];
  connect(_port: number, _host: string, done: () => void): void {
    done();
  }
  send(packet: Buffer, done?: (error: Error | null) => void): void {
    this.sent.push(packet);
    done?.(null);
    const decoded = decodePacket(packet);
    if (this.autoAnswer && decoded.ok && decoded.packet.type === 'command') {
      const { sequence } = decoded.packet;
      this.commandTimes.push(Date.now());
      queueMicrotask(() => this.answer(sequence));
    }
  }
  close(): void {
    this.closed = true;
  }

  /** Command packets the client sent, decoded. */
  commands(): { sequence: number; command: string }[] {
    return this.sent.flatMap(packet => {
      const decoded = decodePacket(packet);
      return decoded.ok && decoded.packet.type === 'command'
        ? [{ sequence: decoded.packet.sequence, command: decoded.packet.data.toString('utf8') }]
        : [];
    });
  }

  answer(sequence: number, text = ''): void {
    const payload = Buffer.concat([Buffer.from([sequence]), Buffer.from(text)]);
    this.emit('message', encodePacket(PACKET_TYPE.COMMAND, payload));
  }
}

const clients: BattlEyeRconClient[] = [];
const servers: FakeBattlEyeServer[] = [];

function create(options: Partial<BattlEyeRconClientOptions>) {
  const rcon = new BattlEyeRconClient({
    host: '127.0.0.1',
    port: 2310,
    password: PASSWORD,
    ...options,
  });
  clients.push(rcon);
  return rcon;
}

async function loggedIn(options: Partial<BattlEyeRconClientOptions> = {}) {
  const socket = new FakeSocket();
  const rcon = create({ createSocket: () => socket as unknown as dgram.Socket, ...options });
  const login = rcon.login();
  socket.emit('message', encodePacket(PACKET_TYPE.LOGIN, Buffer.from([1])));
  await expect(login).resolves.toEqual({ ok: true });
  return { rcon, socket };
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map(c => c.close()));
  await Promise.all(servers.splice(0).map(s => s.close()));
  vi.useRealTimers();
});

describe('BattlEyeRconClient keep-alive', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('sends an empty command at least every 45 s while idle and stays logged in', async () => {
    const { rcon, socket } = await loggedIn({ keepAliveMs: KEEP_ALIVE_MS });

    socket.autoAnswer = true;
    const start = Date.now();

    await vi.advanceTimersByTimeAsync(300_000);

    const times = [start, ...socket.commandTimes, Date.now()];
    const gaps = times.slice(1).map((time, i) => time - (times[i] as number));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(45_000);
    expect(socket.commands().every(({ command }) => command === '')).toBe(true);
    expect(rcon.isLoggedIn).toBe(true);
    expect(socket.closed).toBe(false);
  });

  it('sends nothing on its own without the keep-alive option', async () => {
    const { socket } = await loggedIn();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(socket.sent).toHaveLength(1);
  });

  it('does not disturb a command in progress', async () => {
    const { rcon, socket } = await loggedIn({
      keepAliveMs: KEEP_ALIVE_MS,
      commandAttemptTimeoutMs: 60_000,
    });
    const players = rcon.command('players');
    await vi.advanceTimersByTimeAsync(KEEP_ALIVE_MS);

    const [command, keepAlive] = socket.commands();
    expect(keepAlive?.command).toBe('');
    expect(keepAlive?.sequence).not.toBe(command?.sequence);
    socket.answer(keepAlive?.sequence ?? -1);
    socket.answer(command?.sequence ?? -1, 'the list');

    await expect(players).resolves.toEqual({ ok: true, response: 'the list' });
    expect(rcon.isLoggedIn).toBe(true);
  });

  it('closes the session and sends nothing more when a keep-alive gets no reply', async () => {
    const { rcon, socket } = await loggedIn({ keepAliveMs: KEEP_ALIVE_MS });

    await vi.advanceTimersByTimeAsync(KEEP_ALIVE_MS + 15_000);

    expect(rcon.isLoggedIn).toBe(false);
    expect(socket.closed).toBe(true);
    const sent = socket.sent.length;
    await vi.advanceTimersByTimeAsync(600_000);
    expect(socket.sent).toHaveLength(sent);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases the socket and its timers on a socket error and fails the pending command', async () => {
    const { rcon, socket } = await loggedIn({ keepAliveMs: KEEP_ALIVE_MS });
    const players = rcon.command('players');

    socket.emit('error', Object.assign(new Error('reset'), { code: 'ECONNRESET' }));

    await expect(players).resolves.toMatchObject({ ok: false, error: 'connection_lost' });
    expect(rcon.isLoggedIn).toBe(false);
    expect(socket.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sends no further packets and keeps no timer after close', async () => {
    const { rcon, socket } = await loggedIn({ keepAliveMs: KEEP_ALIVE_MS });
    const players = rcon.command('players');

    await rcon.close();

    await expect(players).resolves.toMatchObject({ ok: false, error: 'connection_lost' });
    const sent = socket.sent.length;
    await vi.advanceTimersByTimeAsync(600_000);
    expect(socket.sent).toHaveLength(sent);
    expect(socket.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('settles a waiting login at once when closed, leaving no timer', async () => {
    const socket = new FakeSocket();
    const rcon = create({ createSocket: () => socket as unknown as dgram.Socket });
    const login = rcon.login();

    await rcon.close();

    await expect(login).resolves.toMatchObject({ ok: false, error: 'unreachable' });
    expect(socket.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('BattlEyeRconClient release and stray packets', () => {
  it('sends no login when closed while the socket is still connecting', async () => {
    const socket = new FakeSocket();
    let connected: () => void = () => undefined;
    socket.connect = (_port, _host, done) => {
      connected = done;
    };
    const rcon = create({ createSocket: () => socket as unknown as dgram.Socket });
    const login = rcon.login();

    await rcon.close();
    connected();

    await expect(login).resolves.toMatchObject({ ok: false });
    expect(socket.sent).toEqual([]);
  });

  it('ignores a repeated login reply after login', async () => {
    const { rcon, socket } = await loggedIn();

    socket.emit('message', encodePacket(PACKET_TYPE.LOGIN, Buffer.from([0])));

    expect(rcon.isLoggedIn).toBe(true);
    expect(socket.sent).toHaveLength(1);
  });
});

describe('BattlEyeRconClient against a BattlEye server', () => {
  async function connected(respond?: (command: string) => string, partSize?: number) {
    const server = await FakeBattlEyeServer.start({ password: PASSWORD, respond, partSize });
    servers.push(server);
    const rcon = create({ port: server.port });
    await expect(rcon.login()).resolves.toEqual({ ok: true });
    return { server, rcon };
  }

  it('acknowledges every server message with its sequence number, repeats included', async () => {
    const { server, rcon } = await connected();

    server.sendMessage(0, 'Player connected');
    server.sendMessage(0, 'Player connected');
    server.sendMessage(255, '(Global) hello');

    await vi.waitFor(() => expect(server.acks).toEqual([0, 0, 255]));
    expect(rcon.isLoggedIn).toBe(true);
  });

  it('keeps a command intact while server messages arrive', async () => {
    const peer: { server?: FakeBattlEyeServer } = {};
    const session = await connected(() => {
      peer.server?.sendMessage(3, 'chat during the command');
      return 'the list';
    });
    peer.server = session.server;

    await expect(session.rcon.command('players')).resolves.toEqual({
      ok: true,
      response: 'the list',
    });
    await vi.waitFor(() => expect(session.server.acks).toEqual([3]));
  });

  it('reads a player list that arrives in several parts', async () => {
    const { rcon } = await connected(() => PLAYERS_REPLY, 16);

    const result = await rcon.command('players');

    expect(result.ok && parsePlayersResponse(result.response)).toEqual(PARSED_PLAYERS);
  });
});
