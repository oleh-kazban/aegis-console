import type { TableColumnItem } from '@aegis/ui';
import { i18n } from '@aegis/web/core/i18n';

export type PlayerColumnId =
  | 'nickname'
  | 'status'
  | 'lastSeen'
  | 'ban'
  | 'whitelist'
  | 'steam64'
  | 'uid'
  | 'guid'
  | 'ip'
  | 'ping'
  | 'rconId'
  | 'actions';

export const PLAYER_COLUMNS_STORAGE_KEY = 'dsm.players.table.columns';
export const TRAILING_PLAYER_COLUMN_IDS: readonly PlayerColumnId[] = ['actions'];

function column(id: PlayerColumnId, isVisible: boolean, canHide = true): TableColumnItem {
  return {
    id,
    get label() {
      return i18n.t(`players.columns.${id}`);
    },
    isVisible,
    canHide,
  };
}

export const DEFAULT_PLAYER_COLUMNS: TableColumnItem[] = [
  column('nickname', true, false),
  column('status', true),
  column('lastSeen', true),
  column('ban', true),
  column('whitelist', true),
  column('steam64', true),
  column('uid', false),
  column('guid', false),
  column('ip', false),
  column('ping', false),
  column('rconId', false),
  column('actions', true, false),
];
