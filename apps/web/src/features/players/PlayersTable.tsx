import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Ban, Search, ShieldCheck, ShieldOff, UserMinus, Users } from 'lucide-react';

import type { ServerPlayerRowDto } from '@aegis/api-contracts';
import {
  Table,
  TableBody,
  TableCell,
  type TableColumnItem,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@aegis/ui';

import type { PlayerColumnId } from './players.columns';
import {
  getRowActions,
  type PlayerAction,
  type PlayerEmptyState,
  type PlayerFileState,
  playerLabel,
} from './players.rows';
import { PLAYER_COLUMN_REGISTRY } from './players.table-columns';

const ACTION_ICONS: Record<PlayerAction, ReactNode> = {
  addToWhitelist: <ShieldCheck className="w-4 h-4" />,
  removeFromWhitelist: <ShieldOff className="w-4 h-4" />,
  kick: <UserMinus className="w-4 h-4" />,
  ban: <Ban className="w-4 h-4" />,
  liftBan: <ShieldOff className="w-4 h-4" />,
};

const DESTRUCTIVE: readonly PlayerAction[] = ['removeFromWhitelist', 'ban'];

function emptyIcon(state: PlayerEmptyState): ReactNode {
  if (state === 'noMatch') return <Search className="w-5 h-5" />;
  if (state === 'banned' || state === 'bansUnknown') return <Ban className="w-5 h-5" />;
  if (state === 'whitelisted' || state === 'whitelistUnknown') {
    return <ShieldCheck className="w-5 h-5" />;
  }
  return <Users className="w-5 h-5" />;
}

export function PlayersTable({
  rows,
  columns,
  isLoading,
  emptyState,
  announceEmpty,
  now,
  files,
  busyKeys,
  onAction,
}: {
  rows: ServerPlayerRowDto[];
  /** Visible columns, in order. */
  columns: TableColumnItem[];
  isLoading: boolean;
  emptyState: PlayerEmptyState;
  /** Set when a search or filter is why there are no rows. */
  announceEmpty: boolean;
  now: number;
  files: PlayerFileState;
  /** Rows with a direct write in progress. */
  busyKeys: ReadonlySet<string>;
  onAction: (action: PlayerAction, row: ServerPlayerRowDto) => void;
}) {
  const { t } = useTranslation();
  const emptyTitle =
    emptyState === 'noMatch' ? t('players.noMatch.title') : t(`players.empty.${emptyState}.title`);
  const emptyDescription =
    emptyState === 'noMatch'
      ? t('players.noMatch.description')
      : t(`players.empty.${emptyState}.description`);

  const menuOptions = (row: ServerPlayerRowDto) =>
    getRowActions(row, files).map(action => ({
      id: action,
      label: t(`players.actions.${action}`),
      icon: ACTION_ICONS[action],
      destructive: DESTRUCTIVE.includes(action),
      onSelect: () => onAction(action, row),
    }));

  return (
    <>
      <span role="status" className="sr-only">
        {announceEmpty ? emptyTitle : ''}
      </span>
      <Table aria-label={t('players.tableLabel')}>
        <TableHeader>
          <TableRow>
            {columns.map(column => {
              const definition = PLAYER_COLUMN_REGISTRY[column.id as PlayerColumnId];
              return (
                <TableHead
                  key={column.id}
                  align={definition.align}
                  className={definition.headClassName}
                >
                  {column.label}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody isLoading={isLoading} loadingColumns={columns.length}>
          {rows.length === 0 ? (
            <TableEmpty
              colSpan={columns.length}
              icon={emptyIcon(emptyState)}
              title={emptyTitle}
              description={emptyDescription}
            />
          ) : (
            rows.map(row => {
              const context = {
                ...files,
                row,
                now,
                menuLabel: t('players.actions.menuLabel', { name: playerLabel(row) }),
                menuOptions: menuOptions(row),
                menuDisabled: busyKeys.has(row.key),
              };
              return (
                <TableRow key={row.key}>
                  {columns.map(column => {
                    const definition = PLAYER_COLUMN_REGISTRY[column.id as PlayerColumnId];
                    return (
                      <TableCell
                        key={column.id}
                        align={definition.align}
                        className={definition.cellClassName}
                      >
                        {definition.renderCell(context)}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </>
  );
}
