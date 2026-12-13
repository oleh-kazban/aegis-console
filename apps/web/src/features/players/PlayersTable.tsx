import { useTranslation } from 'react-i18next';

import { Search, Users } from 'lucide-react';

import type { ServerPlayerDto } from '@aegis/api-contracts';
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@aegis/ui';

const COLUMN_COUNT = 4;

function NoValue() {
  const { t } = useTranslation();
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t('players.noValue')}</span>
    </>
  );
}

function matches(player: ServerPlayerDto, term: string): boolean {
  return [player.name, player.guid ?? ''].some(value => value.toLowerCase().includes(term));
}

/** Read-only list of connected players. `players` is `undefined` while the first answer loads. */
export function PlayersTable({
  players,
  search,
}: {
  players: ServerPlayerDto[] | undefined;
  search: string;
}) {
  const { t } = useTranslation();
  const term = search.trim().toLowerCase();
  const rows = (players ?? [])
    .filter(player => matches(player, term))
    .sort((a, b) => a.slot - b.slot);
  const noMatch = Boolean(players?.length) && rows.length === 0;

  return (
    <>
      <span role="status" className="sr-only">
        {noMatch ? t('players.noMatch.title') : ''}
      </span>
      <Table aria-label={t('players.tableLabel')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('players.columns.name')}</TableHead>
            <TableHead>{t('players.columns.guid')}</TableHead>
            <TableHead>{t('players.columns.ip')}</TableHead>
            <TableHead align="right">{t('players.columns.ping')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody isLoading={!players} loadingColumns={COLUMN_COUNT}>
          {rows.length === 0 ? (
            <TableEmpty
              colSpan={COLUMN_COUNT}
              icon={noMatch ? <Search className="w-5 h-5" /> : <Users className="w-5 h-5" />}
              title={noMatch ? t('players.noMatch.title') : t('players.empty.title')}
              description={
                noMatch ? t('players.noMatch.description') : t('players.empty.description')
              }
            />
          ) : (
            rows.map(player => (
              <TableRow key={player.slot}>
                <TableCell className="min-w-40 wrap-anywhere">
                  <bdi>{player.name}</bdi>
                  {player.lobby && <Tag className="ml-2">{t('players.lobby')}</Tag>}
                </TableCell>
                <TableCell className="font-mono whitespace-nowrap">
                  {player.guid ?? <NoValue />}
                </TableCell>
                <TableCell className="font-mono whitespace-nowrap">{player.ip}</TableCell>
                <TableCell align="right" className="tabular-nums">
                  {player.ping ?? <NoValue />}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </>
  );
}
