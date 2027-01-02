import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  apiErrorResponseSchema,
  banPlayerResponseSchema,
  kickPlayerResponseSchema,
} from '@aegis/api-contracts';
import { servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { EMPTY_REPLY, PLAYERS_REPLY } from '../services/players/__fixtures__/fake-player-rcon';

import {
  createHarness,
  disposeHarnesses,
  GUID_ONE,
  GUID_TWO,
  type Harness,
  request,
  RUNNING_ID,
  STOPPED_ID,
} from './__fixtures__/players-harness';

afterEach(disposeHarnesses);

const UNKNOWN_ID = '66666666-6666-4666-a666-666666666666';

const act = (
  h: Harness,
  action: string,
  payload: Record<string, unknown> = { guid: GUID_ONE, durationMinutes: 60 },
  serverId = RUNNING_ID,
) => request(h, 'POST', `players/${action}`, { payload, serverId });

const errorOf = (response: { json: () => unknown }) =>
  apiErrorResponseSchema.parse(response.json()).errorCode;

describe('kick and ban by slot (DSM-00197, DSM-00198)', () => {
  it('kicks after checking that the slot still holds the player', async () => {
    const h = await createHarness();

    const response = await act(h, '0/kick', { guid: GUID_ONE.toUpperCase(), reason: 'AFK' });

    expect(response.statusCode).toBe(200);
    expect(kickPlayerResponseSchema.parse(response.json())).toEqual({
      kicked: true,
      slot: 0,
      reason: 'AFK',
    });
    expect(h.players.commands).toEqual(['players', 'kick 0 AFK']);
  });

  it('bans after checking that the slot still holds the player', async () => {
    const h = await createHarness();

    const response = await act(h, '0/ban', {
      guid: GUID_ONE,
      durationMinutes: 1_440,
      reason: 'Glitching',
    });

    expect(response.statusCode).toBe(200);
    expect(banPlayerResponseSchema.parse(response.json())).toEqual({
      banned: true,
      slot: 0,
      durationMinutes: 1_440,
      reason: 'Glitching',
    });
    expect(h.players.commands).toEqual(['players', 'ban 0 1440 Glitching']);
  });

  it.each([
    ['the slot is empty', '7', GUID_ONE],
    ['the slot holds another player', '0', GUID_TWO],
    ['the player in the slot has no GUID', '1', GUID_ONE],
  ])('sends nothing and answers 409 when %s', async (_label, slot, guid) => {
    const h = await createHarness();

    for (const action of ['kick', 'ban']) {
      const response = await act(h, `${slot}/${action}`, { guid, durationMinutes: 0 });

      expect(response.statusCode).toBe(409);
      expect(errorOf(response)).toBe('PLAYER_NOT_IN_SLOT');
    }
    expect(h.players.commands).toEqual(['players', 'players']);
  });

  it('answers 409 for a stopped server without RCON traffic', async () => {
    const h = await createHarness();

    const response = await act(h, '0/kick', { guid: GUID_ONE }, STOPPED_ID);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)).toBe('SERVER_NOT_RUNNING');
    expect(h.players.sessions).toHaveLength(0);
  });

  it('answers 409 without an RCON password', async () => {
    const h = await createHarness();
    h.db.db.update(servers).set({ rconPassword: '' }).where(eq(servers.id, RUNNING_ID)).run();

    const response = await act(h, '0/ban');

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)).toBe('SERVER_RCON_NOT_CONFIGURED');
  });

  it.each([
    ['login_failed', 'SERVER_RCON_LOGIN_FAILED'],
    ['unreachable', 'SERVER_RCON_UNREACHABLE'],
    ['timeout', 'SERVER_RCON_UNREACHABLE'],
  ] as const)('answers 502 for a login that ends in %s', async (error, errorCode) => {
    const h = await createHarness();
    h.players.loginResult = { ok: false, error, message: 'x' };

    const response = await act(h, '0/kick');

    expect(response.statusCode).toBe(502);
    expect(errorOf(response)).toBe(errorCode);
  });

  it('answers 502 and sends no command when the player list cannot be read', async () => {
    const h = await createHarness();
    h.players.commandResult = () => ({ ok: true, response: 'junk' });

    const response = await act(h, '0/ban');

    expect(response.statusCode).toBe(502);
    expect(errorOf(response)).toBe('SERVER_RCON_UNREACHABLE');
    expect(h.players.commands).toEqual(['players']);
  });

  it('answers 502 when the command itself is lost', async () => {
    const h = await createHarness();
    h.players.commandResult = (_target, command) =>
      command === 'players'
        ? { ok: true, response: PLAYERS_REPLY }
        : { ok: false, error: 'timeout', message: 'x' };

    const response = await act(h, '0/kick');

    expect(response.statusCode).toBe(502);
    expect(errorOf(response)).toBe('SERVER_RCON_UNREACHABLE');
  });

  it.each([
    ['a newline in the reason', '0/kick', { guid: GUID_ONE, reason: 'bad\n#shutdown' }],
    ['no GUID', '0/kick', {}],
    ['a slot out of range', '1000/ban', { guid: GUID_ONE, durationMinutes: 0 }],
    ['no duration', '0/ban', { guid: GUID_ONE }],
  ])('rejects %s before any RCON traffic', async (_label, action, payload) => {
    const h = await createHarness();

    const response = await act(h, action, payload);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('VALIDATION_FAILED');
    expect(h.players.sessions).toHaveLength(0);
  });

  it.each([
    ['POST', 'players/0/kick', { guid: GUID_ONE }],
    ['POST', 'players/0/ban', { guid: GUID_ONE, durationMinutes: 0 }],
    ['POST', 'bans', { target: GUID_ONE, durationMinutes: 0 }],
    ['DELETE', `bans/${GUID_ONE}`, undefined],
    ['POST', 'whitelist', { entries: [{ id: '76561198000000001' }] }],
    ['DELETE', 'whitelist/76561198000000001', undefined],
    ['GET', 'players', undefined],
  ] as const)('answers 404 for an unknown server: %s %s', async (method, route, payload) => {
    const h = await createHarness();

    const response = await request(h, method, route, { payload, serverId: UNKNOWN_ID });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)).toBe('SERVER_NOT_FOUND');
  });

  it('answers 500 for an unexpected failure', async () => {
    const h = await createHarness();
    vi.spyOn(h.app.playerModeration, 'kickPlayer').mockRejectedValue(new Error('boom'));

    const response = await act(h, '0/kick');

    expect(response.statusCode).toBe(500);
  });
});

describe('message to all players (DSM-00196)', () => {
  const send = (h: Harness, payload: object = { message: 'Hi' }, serverId = RUNNING_ID) =>
    request(h, 'POST', 'broadcast', { payload, serverId });

  it.each([
    ['trimmed', '  Event soon  ', 'say -1 Event soon'],
    ['1 character', 'a', 'say -1 a'],
    ['120 Ukrainian characters', 'ї'.repeat(120), 'say -1 ' + 'ї'.repeat(120)],
    ['#, quotes and -1', '#shutdown "x" -1', 'say -1 #shutdown "x" -1'],
  ])('sends exactly one say command, text %s', async (_label, message, command) => {
    const h = await createHarness();

    const response = await send(h, { message });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ sent: true });
    expect(h.players.commands).toEqual([command]);
  });

  it('is accepted when no players are connected', async () => {
    const h = await createHarness();
    h.players.commandResult = (_target, command) => ({
      ok: true,
      response: command === 'players' ? EMPTY_REPLY : '',
    });

    const response = await send(h);

    expect(response.statusCode).toBe(200);
    expect(h.players.commands).toEqual(['say -1 Hi']);
  });

  it('is accepted with a delayed stop pending, which stays as it was', async () => {
    const h = await createHarness();
    const pending = async () =>
      (
        await h.app.inject({
          url: '/api/v1/servers/' + RUNNING_ID,
          headers: { authorization: 'Bearer ' + h.adminToken },
        })
      ).json().pendingStop;
    await request(h, 'POST', 'stop', { payload: { delaySec: 300 }, serverId: RUNNING_ID });
    const before = await pending();

    const response = await send(h);

    expect(before).not.toBeNull();
    expect(response.statusCode).toBe(200);
    expect(await pending()).toEqual(before);
  });

  it.each([
    ['an empty message', { message: '' }, 'message'],
    ['a blank message', { message: '   ' }, 'message'],
    ['no message', {}, 'message'],
    ['121 characters', { message: 'x'.repeat(121) }, 'message'],
    ['a line break', { message: 'Bye\n#shutdown' }, 'message'],
    ['a bidi override', { message: 'a\u202eb' }, 'message'],
    ['an unknown field', { message: 'Hi', slot: 0 }, 'root'],
  ])('answers 400 for %s and sends nothing', async (_label, payload, field) => {
    const h = await createHarness();

    const response = await send(h, payload);

    expect(response.statusCode).toBe(400);
    const body = apiErrorResponseSchema.parse(response.json());
    expect(body.errorCode).toBe('VALIDATION_FAILED');
    expect(body.fieldErrors).toHaveProperty(field);
    expect(h.players.sessions).toHaveLength(0);
  });

  it('answers 400 for a request without a body', async () => {
    const h = await createHarness();

    const response = await request(h, 'POST', 'broadcast', { serverId: RUNNING_ID });

    expect(response.statusCode).toBe(400);
    expect(h.players.sessions).toHaveLength(0);
  });

  it('answers 409 for a stopped server', async () => {
    const h = await createHarness();

    const response = await send(h, { message: 'Hi' }, STOPPED_ID);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)).toBe('SERVER_NOT_RUNNING');
    expect(h.players.sessions).toHaveLength(0);
  });

  it('answers 409 without an RCON password', async () => {
    const h = await createHarness();
    h.db.db.update(servers).set({ rconPassword: '' }).where(eq(servers.id, RUNNING_ID)).run();

    const response = await send(h);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)).toBe('SERVER_RCON_NOT_CONFIGURED');
  });

  it.each([
    ['login_failed', 'SERVER_RCON_LOGIN_FAILED'],
    ['unreachable', 'SERVER_RCON_UNREACHABLE'],
    ['timeout', 'SERVER_RCON_UNREACHABLE'],
  ] as const)('answers 502 for a login that ends in %s', async (error, errorCode) => {
    const h = await createHarness();
    h.players.loginResult = { ok: false, error, message: 'x' };

    const response = await send(h);

    expect(response.statusCode).toBe(502);
    expect(errorOf(response)).toBe(errorCode);
    expect(h.players.commands).toEqual([]);
  });

  it('answers 502 when the command times out', async () => {
    const h = await createHarness();
    h.players.commandResult = () => ({ ok: false, error: 'timeout', message: 'x' });

    const response = await send(h);

    expect(response.statusCode).toBe(502);
    expect(errorOf(response)).toBe('SERVER_RCON_UNREACHABLE');
  });

  it.each([
    ['401 without a session', undefined, 401],
    ['403 for a setup user', 'setup', 403],
    ['200 for root', 'root', 200],
  ] as const)('answers %s', async (_label, role, status) => {
    const h = await createHarness();

    const response = await h.app.inject({
      method: 'POST',
      url: '/api/v1/servers/' + RUNNING_ID + '/broadcast',
      headers: role ? { authorization: 'Bearer ' + signSession(h.app, { role }).accessToken } : {},
      payload: { message: 'Hi' },
    });

    expect(response.statusCode).toBe(status);
    expect(h.players.commands).toHaveLength(status === 200 ? 1 : 0);
  });

  it('answers 404 for an unknown server and sends nothing', async () => {
    const h = await createHarness();

    const response = await send(h, { message: 'Hi' }, UNKNOWN_ID);

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)).toBe('SERVER_NOT_FOUND');
    expect(h.players.sessions).toHaveLength(0);
  });
});
