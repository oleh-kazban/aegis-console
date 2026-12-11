import { describe, expect, it } from 'vitest';

import { serverQuerySchema } from './query.contract';

const info = {
  name: 'Namalsk',
  map: 'namalsk',
  players: 3,
  maxPlayers: 60,
  bots: 0,
  version: '1.26.158',
  passwordProtected: false,
  vac: true,
  keywords: 'battleye',
  rttMs: 4,
};

describe('serverQuerySchema', () => {
  it('accepts an answer with its time and an unavailable state with a reason', () => {
    const answer = { available: true, info, queriedAt: '2026-12-11T20:00:00.000Z' };
    const missing = { available: false, reason: 'timeout' };

    expect(serverQuerySchema.parse(answer)).toEqual(answer);
    expect(serverQuerySchema.parse(missing)).toEqual(missing);
  });

  it.each([
    ['an unknown reason', { available: false, reason: 'asleep' }],
    ['an answer without info', { available: true, queriedAt: '2026-12-11T20:00:00.000Z' }],
    [
      'a negative player count',
      { available: true, info: { ...info, players: -1 }, queriedAt: '2026-12-11T20:00:00.000Z' },
    ],
  ])('rejects %s', (_name, payload) => {
    expect(serverQuerySchema.safeParse(payload).success).toBe(false);
  });
});
