import { describe, expect, it } from 'vitest';

import { serverPlayersSchema } from './players.contract';

const player = {
  slot: 0,
  name: 'Survivor One',
  guid: '0123456789abcdef0123456789abcdef',
  ip: '192.0.2.10',
  ping: 32,
  lobby: false,
};
const list = { available: true, queriedAt: '2026-12-12T10:00:00.000Z', players: [player] };

describe('serverPlayersSchema', () => {
  it('accepts a list, an empty list and a player without a GUID or ping', () => {
    expect(serverPlayersSchema.parse(list)).toEqual(list);
    expect(serverPlayersSchema.safeParse({ ...list, players: [] }).success).toBe(true);
    const bare = { ...list, players: [{ ...player, guid: null, ping: null, lobby: true }] };
    expect(serverPlayersSchema.parse(bare)).toEqual(bare);
  });

  it.each([
    'not-running',
    'not-configured',
    'secret-unavailable',
    'login-failed',
    'unreachable',
    'timeout',
    'bad-response',
  ])('accepts the reason %s', reason => {
    expect(serverPlayersSchema.parse({ available: false, reason })).toEqual({
      available: false,
      reason,
    });
  });

  it.each([
    ['an unknown reason', { available: false, reason: 'asleep' }],
    ['no reason', { available: false }],
    ['no answer time', { available: true, players: [] }],
    ['no list', { available: true, queriedAt: list.queriedAt }],
    ['a negative ping', { ...list, players: [{ ...player, ping: -1 }] }],
    ['a negative slot', { ...list, players: [{ ...player, slot: -1 }] }],
    ['a player without a GUID field', { ...list, players: [{ ...player, guid: undefined }] }],
  ])('rejects %s', (_label, payload) => {
    expect(serverPlayersSchema.safeParse(payload).success).toBe(false);
  });
});
