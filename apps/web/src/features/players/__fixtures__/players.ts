import type {
  ServerBanDto,
  ServerPlayerRowDto,
  ServerPlayersDto,
  ServerPlayersUnavailableReason,
} from '@aegis/api-contracts';

/** Made-up names, IDs and documentation IPs (RFC 5737). */
export const GUID = '0123456789abcdef0123456789abcdef';
export const OTHER_GUID = 'ffffffffffffffffffffffffffffffff';
export const STEAM64 = '76561198000000001';
export const UID = `${'A'.repeat(43)}=`;
export const QUERIED_AT = '2026-12-12T10:00:00.000Z';
export const SEEN_AT = '2026-12-10T08:30:00.000Z';

/** A never-seen row with nothing known; give it what the case needs. */
export const row = (overrides: Partial<ServerPlayerRowDto> = {}): ServerPlayerRowDto => ({
  key: overrides.guid ?? overrides.name ?? 'row',
  name: null,
  steam64: null,
  uid: null,
  guid: null,
  ip: null,
  ping: null,
  slot: null,
  lobby: false,
  online: false,
  lastSeenAt: null,
  ban: null,
  whitelist: null,
  ...overrides,
});

export const ban = (overrides: Partial<ServerBanDto> = {}): ServerBanDto => ({
  target: GUID,
  targetType: 'guid',
  expiresAt: null,
  reason: '',
  ...overrides,
});

export const ALPHA = row({
  key: GUID,
  name: 'Alpha',
  steam64: STEAM64,
  uid: UID,
  guid: GUID,
  ip: '192.0.2.1',
  ping: 40,
  slot: 0,
  online: true,
  lastSeenAt: QUERIED_AT,
});

export const BRAVO = row({
  key: OTHER_GUID,
  name: 'Bravo',
  guid: OTHER_GUID,
  ip: '192.0.2.2',
  lastSeenAt: SEEN_AT,
});

/** Banned and never seen. */
export const CHARLIE_BAN = row({
  key: 'c'.repeat(32),
  guid: 'c'.repeat(32),
  ban: ban({ target: 'c'.repeat(32), reason: 'Duping' }),
});

/** Whitelisted and never seen: the note stands in for the nickname. */
export const DELTA_LISTED = row({
  key: 'd'.repeat(32),
  name: 'Delta note',
  steam64: '76561198000000004',
  guid: 'd'.repeat(32),
  whitelist: { comment: 'Delta note' },
});

export const ROWS = [ALPHA, BRAVO, CHARLIE_BAN, DELTA_LISTED];

type Flags = Partial<
  Pick<ServerPlayersDto, 'bansAvailable' | 'whitelistAvailable' | 'whitelistEnabled'>
>;

const files = { bansAvailable: true, whitelistAvailable: true, whitelistEnabled: true };

export const list = (rows: ServerPlayerRowDto[] = ROWS, flags: Flags = {}): ServerPlayersDto => ({
  available: true,
  queriedAt: QUERIED_AT,
  rows,
  ...files,
  ...flags,
});

export const unavailable = (
  reason: ServerPlayersUnavailableReason,
  rows: ServerPlayerRowDto[] = [BRAVO],
  flags: Flags = {},
): ServerPlayersDto => ({ available: false, reason, rows, ...files, ...flags });
