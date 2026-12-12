import type { ServerPlayersDto } from '@aegis/api-contracts';

export const GUID = '0123456789abcdef0123456789abcdef';
export const QUERIED_AT = '2026-12-12T10:00:00.000Z';

/** Made-up names and documentation IPs (RFC 5737). */
export const player = (slot: number, name: string, extra = {}) => ({
  slot,
  name,
  guid: GUID as string | null,
  ip: `192.0.2.${slot + 1}`,
  ping: 40 as number | null,
  lobby: false,
  ...extra,
});

/** Deliberately out of slot order. */
export const PLAYERS = [
  player(5, 'Charlie', { guid: null, ping: null, lobby: true }),
  player(0, 'Alpha'),
  player(2, 'Bravo', { guid: 'ffffffffffffffffffffffffffffffff' }),
];

export const list = (players = PLAYERS): ServerPlayersDto => ({
  available: true,
  queriedAt: QUERIED_AT,
  players,
});
