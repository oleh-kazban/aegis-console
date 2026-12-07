import { type MouseEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type {
  ApiErrorParams,
  ServerDetailDto,
  ServerSummaryDto,
  StopServerRequestDto,
} from '@aegis/api-contracts';
import { Button, Notice } from '@aegis/ui';
import {
  extractApiFieldErrors,
  i18n,
  resolveFieldErrors,
  serverQueries,
  serverQueryKeys,
  type ServerRestartFailure,
  type ServerStopFailure,
} from '@aegis/web/core';

import { GRACEFUL_STOP_COPY, type GracefulStopKind } from '../graceful-stop.copy';
import { formatCountdown, getGracefulStopBlocker, ownsPendingStop } from '../maintenance.utils';
import { useNow } from '../useNow';
import { useServerLifecycleAction } from '../useServerLifecycleAction';

import { LifecycleActionTile } from './LifecycleActionTile';
import { StopServerDialog } from './StopServerDialog';

export interface GracefulStopTileProps {
  kind: GracefulStopKind;
  server: ServerSummaryDto;
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(i18n.language);

/** Title and text of the inline notice for a stop or restart that failed in the background. */
function describeFailure(
  failure: ServerStopFailure | ServerRestartFailure,
  kind: GracefulStopKind,
) {
  const { message } = failure;
  if (kind === 'restart' && 'phase' in failure && failure.phase === 'start') {
    return {
      title: i18n.t('maintenance.restart.startFailedTitle'),
      body: i18n.t('maintenance.failure.startPhase', { message }),
    };
  }
  return {
    title: i18n.t(`maintenance.${kind}.failedTitle`),
    body: i18n.t('maintenance.failure.stillRunning', { message }),
  };
}

/**
 * Graceful stop or restart control (DSM-00171/00172): opens the dialog (now or after a delay),
 * shows its own scheduled stop/restart with a live countdown and Cancel, and a stop/restart that
 * failed in the background (SSE) as an inline notice.
 */
export function GracefulStopTile({ kind, server }: GracefulStopTileProps) {
  const { t } = useTranslation();
  const copy = GRACEFUL_STOP_COPY[kind];
  const hintId = useId();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const detail = useQuery(serverQueries.detail(server.id)).data;
  const pendingStop = detail?.pendingStop ?? null;
  const restartRequested = detail?.restartRequested ?? false;
  const ownPending = pendingStop && ownsPendingStop(kind, restartRequested) ? pendingStop : null;

  const stopFailure = useQuery(serverQueries.stopFailure(server.id)).data;
  const restartFailure = useQuery(serverQueries.restartFailure(server.id)).data;
  const failure = kind === 'restart' ? restartFailure : stopFailure;
  const failureKey =
    kind === 'restart'
      ? serverQueryKeys.restartFailure(server.id)
      : serverQueryKeys.stopFailure(server.id);
  const now = useNow(ownPending !== null);

  const action = useServerLifecycleAction<StopServerRequestDto>({
    serverId: server.id,
    request: copy.request,
    successCode: result => (result.pendingStop ? copy.scheduled : copy.requested),
    successParams: (result: ServerDetailDto): ApiErrorParams =>
      result.pendingStop ? { time: timeOf(result.pendingStop.executeAt) } : {},
    errorTitle: t(`maintenance.${kind}.errorTitle`),
  });
  const cancel = useServerLifecycleAction({
    serverId: server.id,
    request: id => apiClient.servers.cancelStop(id),
    successCode: copy.cancelled,
    errorTitle: t('maintenance.cancelErrorTitle'),
  });

  const blocker = getGracefulStopBlocker({
    kind,
    status: server.status,
    pendingStop,
    restartRequested,
  });
  const isInert = blocker !== null || action.isPending;
  const clearFailure = () => queryClient.setQueryData(failureKey, null);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (isInert) {
      event.preventDefault();
      return;
    }
    setFieldErrors({});
    setDialogOpen(true);
  };

  const handleSubmit = (request: StopServerRequestDto) => {
    clearFailure();
    setFieldErrors({});
    action.run(request, {
      onSuccess: () => setDialogOpen(false),
      onError: error => setFieldErrors(resolveFieldErrors(extractApiFieldErrors(error))),
    });
  };

  const remainingMs = ownPending ? Date.parse(ownPending.executeAt) - now : 0;
  const notice = failure ? describeFailure(failure, kind) : null;

  return (
    <>
      <LifecycleActionTile
        title={t(`maintenance.${kind}.title`)}
        description={t(`maintenance.${kind}.description`)}
        hint={ownPending ? null : blocker}
        hintId={hintId}
        action={
          <div className="space-y-3">
            {notice && (
              <Notice variant="danger" title={notice.title} onClose={clearFailure}>
                {notice.body}
              </Notice>
            )}
            {ownPending ? (
              <>
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs">
                  <p className="font-semibold text-[var(--color-text-main)]">
                    {t(`maintenance.${kind}.scheduledFor`, { time: timeOf(ownPending.executeAt) })}
                  </p>
                  <p className="text-[var(--color-text-secondary)]">
                    {remainingMs > 0
                      ? t(`maintenance.${kind}.countdown`, {
                          countdown: formatCountdown(remainingMs),
                        })
                      : t(`maintenance.${kind}.due`)}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  leftIcon={Undo2}
                  isLoading={cancel.isPending}
                  onClick={() => cancel.run()}
                >
                  {t(`maintenance.${kind}.cancel`)}
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                leftIcon={copy.icon}
                isLoading={action.isPending}
                aria-disabled={isInert || undefined}
                aria-describedby={blocker ? hintId : undefined}
                onClick={handleClick}
              >
                {t(`maintenance.${kind}.button`)}
              </Button>
            )}
          </div>
        }
      />

      {/* Closes by itself if the server stops or a stop/restart is scheduled elsewhere. */}
      {dialogOpen && !blocker && (
        <StopServerDialog
          kind={kind}
          serverName={server.name}
          isPending={action.isPending}
          fieldErrors={fieldErrors}
          onSubmit={handleSubmit}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </>
  );
}
