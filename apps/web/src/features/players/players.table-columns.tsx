import type { ReactNode } from 'react';

import type { ServerPlayerRowDto } from '@aegis/api-contracts';
import { DotsFloatingMenu, type DotsFloatingMenuOption, Tag } from '@aegis/ui';
import { formatUptime } from '@aegis/web/core/format-uptime';
import { i18n } from '@aegis/web/core/i18n';
import { PINNED_CELL, PINNED_HEAD, PINNED_MENU } from '@aegis/web/core/table-columns';

import { Detail, NoValue } from './PlayerCells';
import type { PlayerColumnId } from './players.columns';
import type { PlayerFileState } from './players.rows';

export interface PlayerCellContext extends PlayerFileState {
  row: ServerPlayerRowDto;
  /** When the list arrived; ban time left counts from here. */
  now: number;
  menuLabel: string;
  menuOptions: DotsFloatingMenuOption[];
  menuDisabled: boolean;
}

interface PlayerColumnDefinition {
  align?: 'right';
  headClassName?: string;
  cellClassName?: string;
  renderCell: (context: PlayerCellContext) => ReactNode;
}

const notAvailable = () => <NoValue label={i18n.t('players.noValue')} />;

const idColumn = (value: (row: ServerPlayerRowDto) => string | null): PlayerColumnDefinition => ({
  cellClassName: 'font-mono whitespace-nowrap',
  renderCell: ({ row }) => value(row) ?? notAvailable(),
});

function renderStatus({ row }: PlayerCellContext): ReactNode {
  if (row.online) {
    return (
      <span className="flex items-center gap-1.5">
        <Tag color="success">{i18n.t('players.status.online')}</Tag>
        {row.lobby && <Tag>{i18n.t('players.lobby')}</Tag>}
      </span>
    );
  }
  return (
    <Tag>{i18n.t(row.lastSeenAt ? 'players.status.offline' : 'players.status.neverSeen')}</Tag>
  );
}

// A long ID: it wraps when the table is narrow, but never down to a few letters a line.
const idDetail = (text: string) => (
  <Detail>
    <span className="block min-w-32">{text}</span>
  </Detail>
);

function renderBan({ row, now, bansAvailable }: PlayerCellContext): ReactNode {
  const { ban } = row;
  if (!bansAvailable) return i18n.t('players.ban.unknown');
  if (!ban) return <NoValue label={i18n.t('players.ban.none')} />;
  const left = ban.expiresAt ? Math.max(0, (Date.parse(ban.expiresAt) - now) / 1000) : null;
  return (
    <>
      <Tag color="danger">
        {left === null
          ? i18n.t('players.ban.permanent')
          : i18n.t('players.ban.timeLeft', { time: formatUptime(left) })}
      </Tag>
      {ban.reason && <Detail>{ban.reason}</Detail>}
      {ban.targetType === 'ip' && (
        <Detail>{i18n.t('players.ban.ip', { address: ban.target })}</Detail>
      )}
      {/* With no name and no Steam64, nothing else in the default columns says who this is. */}
      {ban.targetType === 'guid' &&
        !row.name &&
        !row.steam64 &&
        idDetail(i18n.t('players.ban.guid', { id: ban.target }))}
    </>
  );
}

function renderWhitelist({ row, whitelistAvailable }: PlayerCellContext): ReactNode {
  if (!whitelistAvailable) return i18n.t('players.whitelist.unknown');
  if (!row.whitelist) return <NoValue label={i18n.t('players.whitelist.none')} />;
  return (
    <>
      <Tag color="success">{i18n.t('players.whitelist.listed')}</Tag>
      {row.whitelist.comment && <Detail>{row.whitelist.comment}</Detail>}
      {row.uid &&
        !row.name &&
        !row.steam64 &&
        idDetail(i18n.t('players.whitelist.uid', { id: row.uid }))}
    </>
  );
}

export const PLAYER_COLUMN_REGISTRY: Record<PlayerColumnId, PlayerColumnDefinition> = {
  nickname: {
    cellClassName: 'min-w-36 wrap-anywhere',
    renderCell: ({ row }) => (row.name ? <bdi>{row.name}</bdi> : notAvailable()),
  },
  status: { renderCell: renderStatus },
  lastSeen: {
    cellClassName: 'whitespace-nowrap tabular-nums text-[var(--color-text-secondary)]',
    renderCell: ({ row }) => {
      if (row.online) return i18n.t('players.status.now');
      return row.lastSeenAt
        ? new Date(row.lastSeenAt).toLocaleString(i18n.language)
        : i18n.t('players.status.never');
    },
  },
  ban: { renderCell: renderBan },
  whitelist: { renderCell: renderWhitelist },
  steam64: idColumn(row => row.steam64),
  uid: idColumn(row => row.uid),
  guid: idColumn(row => row.guid),
  ip: idColumn(row => row.ip),
  ping: {
    align: 'right',
    cellClassName: 'tabular-nums',
    renderCell: ({ row }) => row.ping ?? notAvailable(),
  },
  rconId: {
    cellClassName: 'tabular-nums',
    renderCell: ({ row }) => (row.online ? row.slot : null) ?? notAvailable(),
  },
  actions: {
    align: 'right',
    // The header text would widen the column, so on phones only screen readers get it.
    headClassName: `${PINNED_MENU} ${PINNED_HEAD} max-md:[&_span]:sr-only`,
    cellClassName: `${PINNED_MENU} ${PINNED_CELL}`,
    renderCell: ({ menuLabel, menuOptions, menuDisabled }) =>
      menuOptions.length > 0 && (
        <DotsFloatingMenu ariaLabel={menuLabel} options={menuOptions} disabled={menuDisabled} />
      ),
  },
};
