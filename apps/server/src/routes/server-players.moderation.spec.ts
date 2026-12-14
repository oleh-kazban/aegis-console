import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  apiErrorResponseSchema,
  banPlayerResponseSchema,
  kickPlayerResponseSchema,
} from '@aegis/api-contracts';
import { servers } from '@aegis/database';

import { PLAYERS_REPLY } from '../services/players/__fixtures__/fake-player-rcon';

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
