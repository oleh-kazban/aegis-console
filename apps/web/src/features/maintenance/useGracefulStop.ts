import { useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type {
  ApiErrorParams,
  ServerDetailDto,
  ServerSummaryDto,
  StopServerRequestDto,
} from '@aegis/api-contracts';
import {
  extractApiFieldErrors,
  i18n,
  resolveFieldErrors,
  serverQueries,
  serverQueryKeys,
} from '@aegis/web/core';

import { GRACEFUL_STOP_COPY, type GracefulStopKind } from './graceful-stop.copy';
import { getGracefulStopBlocker, ownsPendingStop } from './maintenance.utils';
import { useNow } from './useNow';
import { useServerLifecycleAction } from './useServerLifecycleAction';

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(i18n.language);

/**
 * Graceful stop or restart state (DSM-00171/00172), shared by the Maintenance tile and the
 * dashboard header: the blocker, the dialog (now or after a delay), the request, a stop that
 * is scheduled by this control with its countdown, and one that failed in the background.
 */
export function useGracefulStop(kind: GracefulStopKind, server: ServerSummaryDto) {
  const copy = GRACEFUL_STOP_COPY[kind];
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
    errorTitle: i18n.t(`maintenance.${kind}.errorTitle`),
  });
  const cancel = useServerLifecycleAction({
    serverId: server.id,
    request: id => apiClient.servers.cancelStop(id),
    successCode: copy.cancelled,
    errorTitle: i18n.t('maintenance.cancelErrorTitle'),
  });

  const blocker = getGracefulStopBlocker({
    kind,
    status: server.status,
    pendingStop,
    restartRequested,
  });
  const clearFailure = () => queryClient.setQueryData(failureKey, null);

  const openDialog = () => {
    setFieldErrors({});
    setDialogOpen(true);
  };

  const submit = (request: StopServerRequestDto) => {
    clearFailure();
    setFieldErrors({});
    action.run(request, {
      onSuccess: () => setDialogOpen(false),
      onError: error => setFieldErrors(resolveFieldErrors(extractApiFieldErrors(error))),
    });
  };

  return {
    copy,
    blocker,
    isInert: blocker !== null || action.isPending,
    isPending: action.isPending,
    ownPending,
    restartPending: pendingStop !== null && restartRequested,
    remainingMs: ownPending ? Date.parse(ownPending.executeAt) - now : 0,
    failure,
    clearFailure,
    cancel,
    openDialog,
    submit,
    /** Props of the stop dialog; `null` while it is closed. It closes by itself if the server
     * stops or a stop/restart is scheduled elsewhere. */
    dialogProps:
      dialogOpen && !blocker
        ? {
            kind,
            serverName: server.name,
            language: detail?.playerMessageLanguage,
            isPending: action.isPending,
            fieldErrors,
            onSubmit: submit,
            onClose: () => setDialogOpen(false),
          }
        : null,
  };
}
