import { useQuery } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';
import { i18n, serverQueries } from '@aegis/web/core';

import { getStartBlocker } from './maintenance.utils';
import { useServerLifecycleAction } from './useServerLifecycleAction';

/** How often the edit lock / launch readiness is re-read while the page is open. */
const READINESS_REFRESH_MS = 15_000;

/**
 * Start control state (DSM-00169), shared by the Maintenance tile and the dashboard header:
 * why starting is impossible (`blocker`) and the request itself.
 */
export function useStartServer(server: ServerSummaryDto) {
  const readiness = useQuery({
    ...serverQueries.launchCommand(server.id),
    refetchInterval: READINESS_REFRESH_MS,
  });

  const start = useServerLifecycleAction({
    serverId: server.id,
    request: id => apiClient.servers.start(id),
    successCode: 'SERVER_START_REQUESTED',
    errorTitle: i18n.t('maintenance.start.errorTitle'),
  });

  const blocker = getStartBlocker({
    status: server.status,
    preview: readiness.data,
    previewFailed: readiness.isError,
  });

  return {
    blocker,
    isPending: start.isPending,
    isInert: blocker !== null || start.isPending,
    run: () => start.run(),
  };
}
