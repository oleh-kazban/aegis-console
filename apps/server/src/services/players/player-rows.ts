import type {
  ServerBanDto,
  ServerPlayerDto,
  ServerPlayerRowDto,
  ServerPlayersDto,
  ServerWhitelistEntryDto,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import { guidFromSteam64, uidFromSteam64 } from './player-identity';
import type { PlayerListService } from './player-list.service';
import type { PlayerModerationService } from './player-moderation.service';
import type { PlayerRosterService, StoredPlayer } from './player-roster.service';
import type { PlayerWhitelistService } from './player-whitelist.service';

export interface PlayerRowSources {
  online: readonly ServerPlayerDto[];
  queriedAt: string | null;
  stored: readonly StoredPlayer[];
  bans: readonly ServerBanDto[];
  whitelist: readonly ServerWhitelistEntryDto[];
}

type Row = Omit<ServerPlayerRowDto, 'key'>;

const emptyRow = (): Row => ({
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
});

const rowKey = (row: Row): string => {
  if (row.guid) return row.guid;
  return row.uid ? `uid:${row.uid}` : `ip:${row.ip}`;
};

function compareRows(a: ServerPlayerRowDto, b: ServerPlayerRowDto): number {
  if (a.online !== b.online) return a.online ? -1 : 1;
  if (a.online) return (a.slot ?? 0) - (b.slot ?? 0);
  if (a.lastSeenAt && b.lastSeenAt) return b.lastSeenAt.localeCompare(a.lastSeenAt);
  if (a.lastSeenAt || b.lastSeenAt) return a.lastSeenAt ? -1 : 1;
  return (a.name ?? '').localeCompare(b.name ?? '') || a.key.localeCompare(b.key);
}

/** The rows built so far, found by GUID or by UID. */
class RowSet {
  readonly rows: Row[] = [];
  readonly byGuid = new Map<string, Row>();
  readonly byUid = new Map<string, Row>();

  index(row: Row): void {
    if (row.guid) this.byGuid.set(row.guid, row);
    if (row.uid) this.byUid.set(row.uid, row);
  }

  add(values: Partial<Row>): Row {
    const row = { ...emptyRow(), ...values };
    this.rows.push(row);
    this.index(row);
    return row;
  }
}

function markListed(row: Row, comment: string): void {
  row.whitelist = { comment: row.whitelist?.comment || comment };
  if (!row.lastSeenAt) row.name ||= comment || null;
}

function addStored(set: RowSet, stored: readonly StoredPlayer[]): void {
  for (const player of stored) {
    set.add({
      guid: player.guid,
      name: player.name,
      ip: player.ip,
      steam64: player.steam64,
      uid: player.steam64 ? uidFromSteam64(player.steam64) : null,
      lastSeenAt: player.lastSeenAt.toISOString(),
    });
  }
}

// Steam64 entries first: their note wins, and they give a row its UID.
function addWhitelisted(set: RowSet, entries: readonly ServerWhitelistEntryDto[]): void {
  for (const { id, idType, comment } of entries) {
    if (idType !== 'steam64') continue;
    const guid = guidFromSteam64(id);
    const row = set.byGuid.get(guid) ?? set.add({ guid });
    row.steam64 = id;
    row.uid = uidFromSteam64(id);
    set.index(row);
    markListed(row, comment);
  }
  for (const { id, idType, comment } of entries) {
    if (idType !== 'steam64') markListed(set.byUid.get(id) ?? set.add({ uid: id }), comment);
  }
}

function addBans(set: RowSet, bans: readonly ServerBanDto[]): void {
  for (const ban of bans) {
    if (ban.targetType === 'guid') {
      (set.byGuid.get(ban.target) ?? set.add({ guid: ban.target })).ban = ban;
    } else {
      set.add({ ip: ban.target, ban });
    }
  }
}

/** Merges the live list into the rows; returns the players only their slot can tell apart. */
function addOnline(
  set: RowSet,
  online: readonly ServerPlayerDto[],
  queriedAt: string | null,
): ServerPlayerRowDto[] {
  const slotRows: ServerPlayerRowDto[] = [];
  for (const player of online) {
    const guid = player.guid?.toLowerCase() ?? null;
    const live: Partial<Row> = {
      name: player.name,
      ip: player.ip,
      ping: player.ping,
      slot: player.slot,
      lobby: player.lobby,
      online: true,
      lastSeenAt: queriedAt,
    };
    const known = guid ? set.byGuid.get(guid) : undefined;
    if (known && !known.online) {
      Object.assign(known, live);
    } else if (guid && !known) {
      set.add({ ...live, guid });
    } else {
      // No GUID yet, or a second connection of one.
      slotRows.push({ ...emptyRow(), ...live, guid, key: `slot:${player.slot}` });
    }
  }
  return slotRows;
}

/** One row per identity. A GUID and a UID meet only through a Steam64, which derives both. */
export function mergePlayerRows(sources: PlayerRowSources): ServerPlayerRowDto[] {
  const set = new RowSet();
  addStored(set, sources.stored);
  addWhitelisted(set, sources.whitelist);
  addBans(set, sources.bans);
  const slotRows = addOnline(set, sources.online, sources.queriedAt);
  return [...set.rows.map(row => ({ key: rowKey(row), ...row })), ...slotRows].sort(compareRows);
}

export interface PlayersResponseServices {
  playerList: Pick<PlayerListService, 'get'>;
  roster: Pick<PlayerRosterService, 'list'>;
  moderation: Pick<PlayerModerationService, 'listActiveBans'>;
  whitelist: Pick<PlayerWhitelistService, 'list'>;
}

/** `null` when the game file cannot be read, so the rest of the list still shows. */
function readable<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

export async function buildPlayersResponse(
  server: Server,
  { playerList, roster, moderation, whitelist }: PlayersResponseServices,
): Promise<ServerPlayersDto> {
  const live = await playerList.get(server);
  const bans = readable(() => moderation.listActiveBans(server));
  const listed = readable(() => whitelist.list(server));
  const shared = {
    rows: mergePlayerRows({
      online: live.available ? live.players : [],
      queriedAt: live.available ? live.queriedAt : null,
      stored: roster.list(server.id),
      bans: bans ?? [],
      whitelist: listed?.entries ?? [],
    }),
    bansAvailable: bans !== null,
    whitelistAvailable: Boolean(listed?.entries),
    whitelistEnabled: listed?.enableWhitelist ?? null,
  };
  return live.available
    ? { available: true, queriedAt: live.queriedAt, ...shared }
    : { available: false, reason: live.reason, ...shared };
}
