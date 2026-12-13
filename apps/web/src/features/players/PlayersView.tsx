import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { RefreshCw, Search } from 'lucide-react';

import {
  SERVER_PLAYERS_UNAVAILABLE_REASON as REASON,
  SERVER_STATUS,
  type ServerPlayersUnavailableReason,
  type ServerSummaryDto,
} from '@aegis/api-contracts';
import { Button, Input, Notice, StatusTag } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { getServerStatusPresentation, serverQueries, useActiveServer } from '@aegis/web/core';

import { CreateServerModal } from '../server-settings';

import { PlayersTable } from './PlayersTable';

const SETTINGS_REASONS: readonly ServerPlayersUnavailableReason[] = [
  REASON.NOT_CONFIGURED,
  REASON.SECRET_UNAVAILABLE,
  REASON.LOGIN_FAILED,
  REASON.UNREACHABLE,
  // On Windows a closed or wrong RCON port gives no socket error, only silence.
  REASON.TIMEOUT,
];

function UnavailableNotice({
  reason,
  isStarting,
}: {
  reason: ServerPlayersUnavailableReason;
  isStarting: boolean;
}) {
  const { t } = useTranslation();
  const title =
    reason === REASON.NOT_RUNNING && isStarting
      ? t('players.unavailable.not-running.starting')
      : t(`players.unavailable.${reason}.title`);

  return (
    <Notice
      variant={reason === REASON.NOT_RUNNING ? 'info' : 'warning'}
      title={title}
      action={
        SETTINGS_REASONS.includes(reason) ? (
          <Link
            to="/settings/server"
            search
            className="inline-flex min-h-6 items-center underline text-[var(--color-text-main)] focus-visible:focus-ring"
          >
            {t('players.openSettings')}
          </Link>
        ) : undefined
      }
    >
      {t(`players.unavailable.${reason}.description`)}
    </Notice>
  );
}

/** Keyed by server id, so search text and rows never carry over to another server. */
function PlayersPanel({ server }: { server: ServerSummaryDto | null }) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState('');
  const { data, isError, isFetching, errorUpdateCount, refetch } = useQuery(
    serverQueries.players(server?.id ?? ''),
  );

  // The live server status wins over a cached answer: rows leave as soon as the server stops.
  const isStopped = server !== null && server.status !== SERVER_STATUS.RUNNING;
  // While a retry of a failed first request runs, TanStack reports "pending" again.
  const requestFailed = !isStopped && (isError || (!data && errorUpdateCount > 0));
  let reason: ServerPlayersUnavailableReason | null = null;
  if (isStopped) {
    reason = REASON.NOT_RUNNING;
  } else if (!requestFailed && data && !data.available) {
    reason = data.reason;
  }
  const list = !isStopped && data?.available ? data : undefined;
  const showTable = Boolean(list) || (!isStopped && !data && !requestFailed);
  const time = list ? new Date(list.queriedAt).toLocaleTimeString(i18n.language) : '';
  const status = server ? getServerStatusPresentation(server.status) : null;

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
          <Button
            variant="secondary"
            leftIcon={RefreshCw}
            isLoading={isFetching}
            onClick={() => void refetch({ cancelRefetch: false })}
          >
            {t('common.actions.refresh')}
          </Button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Input
          aria-label={t('players.searchLabel')}
          placeholder={t('players.searchPlaceholder')}
          leftIcon={Search}
          containerClassName="w-full sm:max-w-sm"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        {list && (
          <p className="text-xs text-[var(--color-text-secondary)] tabular-nums">
            {t('players.count', { count: list.players.length })} · {t('players.updated', { time })}
          </p>
        )}
      </div>

      {reason && (
        <UnavailableNotice
          key="unavailable"
          reason={reason}
          isStarting={server?.status === SERVER_STATUS.STARTING}
        />
      )}
      {requestFailed && (
        <Notice
          key="failed"
          variant="danger"
          title={list ? t('players.stale.title') : t('players.loadError.title')}
        >
          {list ? t('players.stale.description', { time }) : t('players.loadError.description')}
        </Notice>
      )}

      {showTable && <PlayersTable players={list?.players} search={search} />}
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
