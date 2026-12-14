import { describe, expect, it } from 'vitest';

import {
  addWhitelistEntriesRequestSchema,
  banPlayerRequestSchema,
  banReloadSchema,
  createServerBanRequestSchema,
  kickPlayerRequestSchema,
  playerSlotParamsSchema,
  removeServerBanParamsSchema,
  removeWhitelistEntryParamsSchema,
  serverPlayersSchema,
} from './players.contract';

const GUID = '0123456789abcdef0123456789abcdef';
const STEAM = '76561198000000001';
const SERVER_ID = '11111111-1111-4111-8111-111111111111';

const row = {
  key: GUID,
  name: 'Survivor One',
  steam64: null,
  uid: null,
  guid: GUID,
  ip: '192.0.2.10',
  ping: 32,
  slot: 0,
  lobby: false,
  online: true,
  lastSeenAt: '2026-12-12T10:00:00.000Z',
  ban: { target: GUID, targetType: 'guid', expiresAt: null, reason: '' },
  whitelist: { comment: '' },
};
const shared = {
  rows: [row],
  bansAvailable: true,
  whitelistAvailable: true,
  whitelistEnabled: null,
};
const list = { available: true, queriedAt: '2026-12-12T10:00:00.000Z', ...shared };

describe('serverPlayersSchema', () => {
  it('accepts merged rows', () => {
    expect(serverPlayersSchema.parse(list)).toEqual(list);
  });

  it.each([
    'not-running',
    'not-configured',
    'secret-unavailable',
    'login-failed',
    'unreachable',
    'timeout',
    'bad-response',
  ])('carries stored rows when the live list is %s', reason => {
    const unavailable = { available: false, reason, ...shared };

    expect(serverPlayersSchema.parse(unavailable)).toEqual(unavailable);
  });

  it.each([
    ['an unknown reason', { available: false, reason: 'asleep', ...shared }],
    ['no rows', { available: false, reason: 'timeout' }],
    ['no answer time', { available: true, ...shared }],
    ['a negative ping', { ...list, rows: [{ ...row, ping: -1 }] }],
    ['a negative slot', { ...list, rows: [{ ...row, slot: -1 }] }],
    ['an empty key', { ...list, rows: [{ ...row, key: '' }] }],
    ['no ban availability', { ...list, bansAvailable: undefined }],
  ])('rejects %s', (_label, payload) => {
    expect(serverPlayersSchema.safeParse(payload).success).toBe(false);
  });
});

describe('kick and ban requests', () => {
  it('requires the GUID shown to the operator and lowercases it', () => {
    expect(kickPlayerRequestSchema.parse({ guid: GUID.toUpperCase() })).toEqual({
      guid: GUID,
      reason: '',
    });
    expect(kickPlayerRequestSchema.safeParse({ reason: 'x' }).success).toBe(false);
    expect(kickPlayerRequestSchema.safeParse({ guid: 'abc' }).success).toBe(false);
    expect(banPlayerRequestSchema.safeParse({ durationMinutes: 60 }).success).toBe(false);
  });

  it.each(['line1\nline2', 'чіт', 'x'.repeat(201)])('rejects the reason %j', reason => {
    expect(kickPlayerRequestSchema.safeParse({ guid: GUID, reason }).success).toBe(false);
    expect(
      createServerBanRequestSchema.safeParse({ target: GUID, durationMinutes: 0, reason }).success,
    ).toBe(false);
  });

  it('bounds the duration from permanent to one year', () => {
    const ban = (durationMinutes: number) =>
      banPlayerRequestSchema.safeParse({ guid: GUID, durationMinutes }).success;

    expect([ban(0), ban(525_600), ban(-1), ban(525_601)]).toEqual([true, true, false, false]);
  });

  it('bounds the slot', () => {
    expect(playerSlotParamsSchema.parse({ id: SERVER_ID, slot: '4' })).toEqual({
      id: SERVER_ID,
      slot: 4,
    });
    expect(playerSlotParamsSchema.safeParse({ id: SERVER_ID, slot: '1000' }).success).toBe(false);
  });
});

describe('ban targets', () => {
  it('lowercases a GUID and keeps an IPv4 address', () => {
    expect(
      removeServerBanParamsSchema.parse({ id: SERVER_ID, target: GUID.toUpperCase() }),
    ).toEqual({ id: SERVER_ID, target: GUID });
    expect(
      createServerBanRequestSchema.parse({ target: '203.0.113.10', durationMinutes: 60 }),
    ).toEqual({ target: '203.0.113.10', durationMinutes: 60, reason: '' });
  });

  it.each(['not-valid', '999.0.0.1', `${GUID}\n`.repeat(2)])('rejects %j', target => {
    expect(createServerBanRequestSchema.safeParse({ target, durationMinutes: 0 }).success).toBe(
      false,
    );
  });

  it.each(['reloaded', 'not-running', 'not-reloaded'])('knows the reload result %s', value => {
    expect(banReloadSchema.safeParse(value).success).toBe(true);
  });
});

describe('whitelist requests', () => {
  const add = (entries: unknown[]) => addWhitelistEntriesRequestSchema.safeParse({ entries });

  it('accepts 1 to 200 entries', () => {
    const entries = (count: number) => Array.from({ length: count }, () => ({ id: STEAM }));

    expect([0, 1, 200, 201].map(count => add(entries(count)).success)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it.each([`a\n${STEAM}`, 'a\r\nb', 'a\0b', 'x'.repeat(121)])('rejects the note %j', comment => {
    expect(add([{ id: STEAM, comment }]).success).toBe(false);
  });

  it('accepts a 120-character non-ASCII note', () => {
    expect(add([{ id: STEAM, comment: 'ї'.repeat(120) }]).success).toBe(true);
  });

  it('rejects a bad ID in the body and in the path', () => {
    expect(add([{ id: GUID }]).success).toBe(false);
    expect(
      removeWhitelistEntryParamsSchema.safeParse({ id: SERVER_ID, playerId: '../x' }).success,
    ).toBe(false);
  });
});
