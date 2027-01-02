import type { ServerPlayerRowDto } from '@aegis/api-contracts';

export type PlayerFilter = 'all' | 'online' | 'offline' | 'banned' | 'whitelisted';

export type PlayerAction = 'addToWhitelist' | 'removeFromWhitelist' | 'kick' | 'ban' | 'liftBan';

export type PlayerDialog =
  | { kind: 'addBan' }
  | { kind: 'message' }
  | { kind: 'addWhitelist'; player?: { label: string; nickname: string } }
  | { kind: 'kick'; player: { slot: number; guid: string; name: string } }
  | { kind: 'ban'; player: { name: string; guid: string; slot: number | null } }
  | { kind: 'lift'; target: string; name: string }
  | { kind: 'removeWhitelist'; playerId: string; name: string };

export interface PlayerFileState {
  bansAvailable: boolean;
  whitelistAvailable: boolean;
}

const FILTERS: Record<PlayerFilter, (row: ServerPlayerRowDto) => boolean> = {
  all: () => true,
  online: row => row.online,
  offline: row => !row.online && row.lastSeenAt !== null,
  banned: row => row.ban !== null,
  whitelisted: row => row.whitelist !== null,
};

export function filterPlayerRows(
  rows: readonly ServerPlayerRowDto[],
  filter: PlayerFilter,
  search: string,
): ServerPlayerRowDto[] {
  const term = search.trim().toLowerCase();
  return rows.filter(
    row =>
      FILTERS[filter](row) &&
      (!term ||
        [
          row.name,
          row.steam64,
          row.uid,
          row.guid,
          row.ip,
          row.ban?.reason,
          row.whitelist?.comment,
        ].some(value => value?.toLowerCase().includes(term))),
  );
}

/** The rows of a server that is not running: an answer from before the stop shows nobody online. */
export function toStoppedRows(rows: readonly ServerPlayerRowDto[]): ServerPlayerRowDto[] {
  return rows.map(row => ({ ...row, online: false, slot: null, ping: null, lobby: false }));
}

export function playerLabel(row: ServerPlayerRowDto): string {
  return row.name ?? row.steam64 ?? row.uid ?? row.guid ?? row.ip ?? '';
}

/** The row menu, in order. */
export function getRowActions(
  row: ServerPlayerRowDto,
  { bansAvailable, whitelistAvailable }: PlayerFileState,
): PlayerAction[] {
  const actions: PlayerAction[] = [];
  if (whitelistAvailable) {
    if (row.whitelist) actions.push('removeFromWhitelist');
    else if (row.ban?.targetType !== 'ip') actions.push('addToWhitelist');
  }
  // Without a GUID the slot cannot be verified, so no live action is offered (D-7).
  if (row.online && row.guid && row.slot !== null) actions.push('kick');
  if (bansAvailable) {
    if (row.ban) actions.push('liftBan');
    else if (row.guid) actions.push('ban');
  }
  return actions;
}

/** The dialog a row action opens; `null` when the row lacks what the action needs. */
export function rowDialog(action: PlayerAction, row: ServerPlayerRowDto): PlayerDialog | null {
  const name = playerLabel(row);
  const { guid, slot } = row;
  switch (action) {
    case 'addToWhitelist':
      return { kind: 'addWhitelist', player: { label: name, nickname: row.name ?? '' } };
    case 'removeFromWhitelist': {
      const playerId = row.steam64 ?? row.uid;
      return playerId ? { kind: 'removeWhitelist', playerId, name } : null;
    }
    case 'kick':
      return guid && slot !== null ? { kind: 'kick', player: { slot, guid, name } } : null;
    case 'ban':
      return guid ? { kind: 'ban', player: { name, guid, slot: row.online ? slot : null } } : null;
    case 'liftBan':
      return row.ban ? { kind: 'lift', target: row.ban.target, name } : null;
  }
}

export type PlayerEmptyState =
  PlayerFilter | 'noMatch' | 'bansUnknown' | 'whitelistUnknown' | 'liveUnknown';

/** Why the table has no rows; the first match wins. */
export function getEmptyState({
  filter,
  hasSearch,
  inFilterCount,
  bansAvailable,
  whitelistAvailable,
  liveAvailable,
}: PlayerFileState & {
  filter: PlayerFilter;
  hasSearch: boolean;
  /** Rows the filter keeps before the search. */
  inFilterCount: number;
  liveAvailable: boolean;
}): PlayerEmptyState {
  if (hasSearch && inFilterCount > 0) return 'noMatch';
  if (filter === 'banned' && !bansAvailable) return 'bansUnknown';
  if (filter === 'whitelisted' && !whitelistAvailable) return 'whitelistUnknown';
  if (filter === 'online' && !liveAvailable) return 'liveUnknown';
  return filter;
}
