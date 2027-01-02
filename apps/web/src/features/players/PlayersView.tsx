import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Ban, Megaphone, RefreshCw, ShieldCheck } from 'lucide-react';

import {
  SERVER_PLAYERS_UNAVAILABLE_REASON as REASON,
  SERVER_STATUS,
  type ServerPlayerRowDto,
  type ServerPlayersDto,
  type ServerPlayersUnavailableReason,
  type ServerSummaryDto,
} from '@aegis/api-contracts';
import { Button, Notice, StatusTag, Tooltip } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import {
  getServerStatusPresentation,
  serverQueries,
  useActiveServer,
  useTableColumns,
} from '@aegis/web/core';

import { CreateServerModal } from '../server-settings';

import {
  DEFAULT_PLAYER_COLUMNS,
  PLAYER_COLUMNS_STORAGE_KEY,
  TRAILING_PLAYER_COLUMN_IDS,
} from './players.columns';
import {
  filterPlayerRows,
  getEmptyState,
  type PlayerAction,
  type PlayerDialog,
  type PlayerFilter,
  rowDialog,
  toStoppedRows,
} from './players.rows';
import { PlayersDialogs } from './PlayersDialogs';
import { PlayersNotices } from './PlayersNotices';
import { PlayersTable } from './PlayersTable';
import { PlayersToolbar } from './PlayersToolbar';
import { useDirectWhitelist } from './useDirectWhitelist';

function deriveListState(server: ServerSummaryDto | null, data: ServerPlayersDto | undefined) {
  const isStopped = server !== null && server.status !== SERVER_STATUS.RUNNING;
  let reason: ServerPlayersUnavailableReason | null = null;
  if (isStopped) {
    reason = REASON.NOT_RUNNING;
  } else if (data && !data.available) {
    reason = data.reason;
  }
  const rows = data?.rows ?? [];
  return {
    reason,
    rows: isStopped ? toStoppedRows(rows) : rows,
    queriedAt: !isStopped && data?.available ? data.queriedAt : null,
    bansAvailable: data?.bansAvailable ?? true,
    whitelistAvailable: data?.whitelistAvailable ?? true,
  };
}

/** Why no message can be sent, as a locale key; other RCON failures show on send. */
function messageBlockerKey(reason: ServerPlayersUnavailableReason | null) {
  if (reason === REASON.NOT_RUNNING) return 'players.messageModal.notRunning';
  if (reason === REASON.NOT_CONFIGURED || reason === REASON.SECRET_UNAVAILABLE) {
    return 'players.messageModal.noRcon';
  }
  return null;
}

/**
 * The open dialog. When it closes and the control that opened it is gone with its row, focus moves
 * to the search field instead of the page body.
 */
function usePlayerDialog(dataUpdatedAt: number) {
  const [dialog, setDialog] = useState<PlayerDialog | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const closedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (dialog || closedAtRef.current === null) return;
    if (document.activeElement === document.body) {
      searchRef.current?.focus();
      closedAtRef.current = null;
    } else if (closedAtRef.current !== dataUpdatedAt) {
      closedAtRef.current = null;
    }
  }, [dialog, dataUpdatedAt]);

  const close = () => {
    closedAtRef.current = dataUpdatedAt;
    setDialog(null);
  };
  return { dialog, open: setDialog, close, searchRef };
}

/** Keyed by server id, so search text, filter, dialogs and rows never carry over. */
function PlayersPanel({ server }: { server: ServerSummaryDto | null }) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PlayerFilter>('all');
  const serverId = server?.id ?? '';
  const { data, dataUpdatedAt, isError, isFetching, errorUpdateCount, refetch } = useQuery(
    serverQueries.players(serverId),
  );
  const { dialog, open, close, searchRef } = usePlayerDialog(dataUpdatedAt);
  const columns = useTableColumns(
    PLAYER_COLUMNS_STORAGE_KEY,
    DEFAULT_PLAYER_COLUMNS,
    TRAILING_PLAYER_COLUMN_IDS,
  );
  const directWhitelist = useDirectWhitelist(serverId);
  const blockerId = useId();

  const { reason, rows, queriedAt, bansAvailable, whitelistAvailable } = deriveListState(
    server,
    data,
  );
  const files = { bansAvailable, whitelistAvailable };
  const blockerKey = messageBlockerKey(reason);
  const blocker = blockerKey && t(blockerKey);
  const requestFailed = isError || (!data && errorUpdateCount > 0);
  const inFilter = filterPlayerRows(rows, filter, '');
  const shown = filterPlayerRows(inFilter, 'all', search);
  const time = new Date(queriedAt ?? dataUpdatedAt).toLocaleTimeString(i18n.language);
  const status = server ? getServerStatusPresentation(server.status) : null;

  const handleAction = (action: PlayerAction, row: ServerPlayerRowDto) => {
    if (action === 'addToWhitelist' && directWhitelist.add(row)) return;
    open(rowDialog(action, row));
  };

  return (
    <div className="space-y-6">
      {server && status && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--color-border)]">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
                {t('players.title')}
              </h1>
              <StatusTag status={status.tagStatus} label={status.label} />
            </div>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              <Trans
                t={t}
                i18nKey="players.subtitle"
                values={{ serverName: server.name }}
                components={{
                  server: <span className="font-semibold text-[var(--color-text-main)]" />,
                }}
              />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              leftIcon={RefreshCw}
              isLoading={isFetching}
              onClick={() => void refetch({ cancelRefetch: false })}
            >
              {t('common.actions.refresh')}
            </Button>
            <Tooltip content={blocker} disabled={!blocker}>
              <Button
                variant="secondary"
                leftIcon={Megaphone}
                aria-disabled={blocker ? true : undefined}
                aria-describedby={blocker ? blockerId : undefined}
                onClick={blocker ? undefined : () => open({ kind: 'message' })}
              >
                {t('players.sendMessage')}
              </Button>
            </Tooltip>
            {blocker && (
              <span id={blockerId} className="sr-only">
                {blocker}
              </span>
            )}
            <Button
              variant="secondary"
              leftIcon={ShieldCheck}
              onClick={() => open({ kind: 'addWhitelist' })}
            >
              {t('players.addToWhitelist')}
            </Button>
            <Button variant="primary" leftIcon={Ban} onClick={() => open({ kind: 'addBan' })}>
              {t('players.addBan')}
            </Button>
          </div>
        </div>
      )}

      <PlayersNotices
        reason={reason}
        isStarting={server?.status === SERVER_STATUS.STARTING}
        requestFailed={requestFailed}
        hasData={Boolean(data)}
        time={time}
        bansUnreadable={!bansAvailable}
        whitelistUnreadable={!whitelistAvailable}
        whitelistDisabled={
          data?.whitelistEnabled === false &&
          (filter === 'whitelisted' || rows.some(row => row.whitelist))
        }
      />

      <PlayersToolbar
        searchRef={searchRef}
        search={search}
        onSearchChange={setSearch}
        filter={filter}
        onFilterChange={setFilter}
        columns={columns.columns}
        onColumnVisibilityChange={columns.setVisibility}
        onColumnsReorder={columns.reorder}
        onResetColumns={columns.reset}
        onShowAllColumns={columns.showAll}
      />

      {queriedAt && (
        <p className="text-xs text-[var(--color-text-secondary)] tabular-nums">
          {t('players.count', { count: rows.filter(row => row.online).length })} ·{' '}
          {t('players.updated', { time })}
        </p>
      )}

      {(data || !requestFailed) && (
        <PlayersTable
          rows={shown}
          columns={columns.visibleColumns}
          isLoading={!data}
          emptyState={getEmptyState({
            ...files,
            filter,
            hasSearch: search.trim() !== '',
            inFilterCount: inFilter.length,
            liveAvailable: reason === null,
          })}
          announceEmpty={
            Boolean(data) && shown.length === 0 && (filter !== 'all' || search.trim() !== '')
          }
          now={dataUpdatedAt}
          files={files}
          busyKeys={directWhitelist.busyKeys}
          onAction={handleAction}
        />
      )}

      {server && dialog && <PlayersDialogs serverId={server.id} dialog={dialog} onClose={close} />}
    </div>
  );
}

export function PlayersView() {
  const { t } = useTranslation();
  const [isCreateServerOpen, setIsCreateServerOpen] = useState(false);
  const { servers, activeServer, isLoading, error } = useActiveServer();

  let content;
  if (error && servers.length === 0) {
    content = <Notice variant="danger" title={t('players.serversError')} />;
  } else if (!isLoading && servers.length === 0) {
    content = (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
          {t('players.title')}
        </h1>
        <EmptyServersState onAddServer={() => setIsCreateServerOpen(true)} />
        <CreateServerModal
          isOpen={isCreateServerOpen}
          onClose={() => setIsCreateServerOpen(false)}
        />
      </div>
    );
  } else {
    content = <PlayersPanel key={activeServer?.id ?? ''} server={activeServer} />;
  }

  return <PageContainer>{content}</PageContainer>;
}
