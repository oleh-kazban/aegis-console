import { describe, expect, it } from 'vitest';

import type { ServerBanDto, ServerPlayerDto, ServerWhitelistEntryDto } from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import {
  ALICE_GUID,
  ALICE_UID,
  BOB_GUID,
  BOB_UID,
  STEAM_ALICE,
  STEAM_BOB,
} from './__fixtures__/rpt';
import type { StoredPlayer } from './player-roster.service';
import { buildPlayersResponse, mergePlayerRows, type PlayerRowSources } from './player-rows';

const NOW = '2026-12-12T10:00:00.000Z';

const merge = (sources: Partial<PlayerRowSources>) =>
  mergePlayerRows({
    online: [],
    queriedAt: NOW,
    stored: [],
    bans: [],
    whitelist: [],
    ...sources,
  });

const live = (overrides: Partial<ServerPlayerDto> = {}): ServerPlayerDto => ({
  slot: 0,
  name: 'Alice',
  guid: ALICE_GUID,
  ip: '192.0.2.10',
  ping: 30,
  lobby: false,
  ...overrides,
});
const seen = (overrides: Partial<StoredPlayer> = {}): StoredPlayer => ({
  guid: ALICE_GUID,
  name: 'Alice',
  ip: '192.0.2.10',
  steam64: null,
  firstSeenAt: new Date('2026-12-01T10:00:00.000Z'),
  lastSeenAt: new Date('2026-12-01T10:00:00.000Z'),
  ...overrides,
});
const ban = (target: string, targetType: 'guid' | 'ip' = 'guid'): ServerBanDto => ({
  target,
  targetType,
  expiresAt: null,
  reason: 'r',
});
const listed = (id: string, comment = ''): ServerWhitelistEntryDto => ({
  id,
  idType: id.length === 17 ? 'steam64' : 'bohemia',
  comment,
});

describe('mergePlayerRows', () => {
  it('shows a player who is online, stored, banned and whitelisted once', () => {
    const rows = merge({
      online: [live({ guid: ALICE_GUID.toUpperCase(), name: 'Alice Now' })],
      stored: [seen({ steam64: STEAM_ALICE })],
      bans: [ban(ALICE_GUID)],
      whitelist: [listed(STEAM_ALICE, 'vip')],
    });

    expect(rows).toEqual([
      {
        key: ALICE_GUID,
        name: 'Alice Now',
        steam64: STEAM_ALICE,
        uid: ALICE_UID,
        guid: ALICE_GUID,
        ip: '192.0.2.10',
        ping: 30,
        slot: 0,
        lobby: false,
        online: true,
        lastSeenAt: NOW,
        ban: ban(ALICE_GUID),
        whitelist: { comment: 'vip' },
      },
    ]);
  });

  it('orders online by slot, then by last seen, then never seen by name', () => {
    const rows = merge({
      online: [
        live({ slot: 5, guid: 'a'.repeat(32), name: 'Five' }),
        live({ slot: 2, guid: 'b'.repeat(32), name: 'Two' }),
      ],
      stored: [
        seen({ guid: 'c'.repeat(32), name: 'Older' }),
        seen({
          guid: 'd'.repeat(32),
          name: 'Newer',
          lastSeenAt: new Date('2026-12-05T10:00:00.000Z'),
        }),
      ],
      whitelist: [listed(STEAM_BOB, 'Zed'), listed(STEAM_ALICE, 'Amy')],
    });

    expect(rows.map(row => row.name)).toEqual(['Two', 'Five', 'Newer', 'Older', 'Amy', 'Zed']);
  });

  it('keeps the order of unnamed never-seen rows stable', () => {
    const rows = merge({ bans: [ban('b'.repeat(32)), ban('a'.repeat(32))] });

    expect(rows.map(row => row.key)).toEqual(['a'.repeat(32), 'b'.repeat(32)]);
  });

  it('derives the other identifiers of a never-seen Steam64 entry', () => {
    expect(merge({ whitelist: [listed(STEAM_ALICE, 'vip')] })).toEqual([
      expect.objectContaining({
        key: ALICE_GUID,
        steam64: STEAM_ALICE,
        uid: ALICE_UID,
        guid: ALICE_GUID,
        name: 'vip',
        lastSeenAt: null,
        online: false,
      }),
    ]);
  });

  it('has no name for a never-seen entry without a note', () => {
    expect(merge({ whitelist: [listed(STEAM_ALICE)] })[0]?.name).toBeNull();
  });

  it('keeps the nickname of a seen player over the whitelist note', () => {
    const rows = merge({
      stored: [seen({ steam64: STEAM_ALICE })],
      whitelist: [listed(STEAM_ALICE, 'note')],
    });

    expect(rows).toMatchObject([{ name: 'Alice', whitelist: { comment: 'note' } }]);
  });

  it('keeps a UID-only entry and a GUID-only ban apart until a Steam64 links them', () => {
    const apart = merge({ bans: [ban(ALICE_GUID)], whitelist: [listed(ALICE_UID)] });
    expect(apart.map(row => row.key).sort()).toEqual([ALICE_GUID, `uid:${ALICE_UID}`].sort());

    const linked = merge({
      stored: [seen({ steam64: STEAM_ALICE })],
      bans: [ban(ALICE_GUID)],
      whitelist: [listed(ALICE_UID, 'x')],
    });
    expect(linked).toMatchObject([{ ban: ban(ALICE_GUID), whitelist: { comment: 'x' } }]);
  });

  it('joins the UID and Steam64 entries of one player, with the Steam64 note', () => {
    const rows = merge({
      whitelist: [listed(BOB_UID, 'uid note'), listed(STEAM_BOB, 'steam note')],
    });

    expect(rows).toMatchObject([{ guid: BOB_GUID, whitelist: { comment: 'steam note' } }]);
  });

  it('gives an IP ban its own row and marks no player with that IP', () => {
    const rows = merge({ stored: [seen()], bans: [ban('192.0.2.10', 'ip')] });

    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.guid)?.ban).toBeNull();
    expect(rows.find(row => !row.guid)).toMatchObject({
      key: 'ip:192.0.2.10',
      ip: '192.0.2.10',
      lastSeenAt: null,
    });
  });

  it('keys an online player without a GUID, and a second connection, by slot', () => {
    const rows = merge({
      online: [live({ slot: 0 }), live({ slot: 1, guid: null }), live({ slot: 2 })],
    });

    expect(rows.map(row => row.key)).toEqual([ALICE_GUID, 'slot:1', 'slot:2']);
  });
});

describe('buildPlayersResponse', () => {
  const server = { id: 'a' } as Server;
  const services = {
    playerList: { get: async () => ({ available: false, reason: 'timeout' }) as const },
    roster: { list: () => [seen()] },
    moderation: { listActiveBans: () => [ban(BOB_GUID)] },
    whitelist: {
      list: () => ({ entries: [listed(STEAM_ALICE, 'vip')], enableWhitelist: false }),
    },
  };
  const fail = () => {
    throw new Error('unreadable');
  };

  it('keeps stored, banned and listed rows when the live list is unavailable', async () => {
    const response = await buildPlayersResponse(server, services);

    expect(response).toMatchObject({
      available: false,
      reason: 'timeout',
      bansAvailable: true,
      whitelistAvailable: true,
      whitelistEnabled: false,
    });
    expect(response.rows).toHaveLength(2);
  });

  it('keeps the other rows and says that the ban list could not be read', async () => {
    const response = await buildPlayersResponse(server, {
      ...services,
      moderation: { listActiveBans: fail },
    });

    expect(response).toMatchObject({ bansAvailable: false, whitelistAvailable: true });
    expect(response.rows).toHaveLength(1);
  });

  it('keeps the flag when only whitelist.txt could not be read', async () => {
    const response = await buildPlayersResponse(server, {
      ...services,
      whitelist: { list: () => ({ entries: null, enableWhitelist: true }) },
    });

    expect(response).toMatchObject({ whitelistAvailable: false, whitelistEnabled: true });
    expect(response.rows).toHaveLength(2);
  });

  it('keeps the other rows and says that the whitelist could not be read', async () => {
    const response = await buildPlayersResponse(server, {
      ...services,
      whitelist: { list: fail },
    });

    expect(response).toMatchObject({
      bansAvailable: true,
      whitelistAvailable: false,
      whitelistEnabled: null,
    });
    expect(response.rows).toHaveLength(2);
  });
});
