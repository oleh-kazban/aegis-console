import { useState } from 'react';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core';

import { getForceStopBlocker } from './maintenance.utils';
import { useServerLifecycleAction } from './useServerLifecycleAction';

/**
 * Force-stop state (DSM-00170), shared by the Maintenance tile and the dashboard header: why it
 * is impossible (`blocker`), and the confirmation that always comes first (`confirmOpen`).
 */
export function useForceStop(server: ServerSummaryDto) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const forceStop = useServerLifecycleAction({
    serverId: server.id,
    request: id => apiClient.servers.forceStop(id),
    successCode: 'SERVER_FORCE_STOPPED',
    errorTitle: i18n.t('maintenance.forceStop.errorTitle'),
  });

  const blocker = getForceStopBlocker(server.status);

  return {
    blocker,
    isPending: forceStop.isPending,
    isInert: blocker !== null || forceStop.isPending,
    /** Open while confirming; closes by itself if the server stops on its own. */
    confirmOpen: confirmOpen && !blocker,
    open: () => setConfirmOpen(true),
    close: () => setConfirmOpen(false),
    confirm: () => forceStop.run(undefined, { onSuccess: () => setConfirmOpen(false) }),
  };
}
