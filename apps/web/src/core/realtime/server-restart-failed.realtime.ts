import type { QueryClient } from '@tanstack/react-query';

import { serverRestartFailedEventSchema } from '@aegis/api-contracts';

import { notifyBackground } from '../notifications/notify';
import { serverQueries, type ServerRestartFailure } from '../server/server.queries';

/**
 * Applies `server.restart.failed` (DSM-00168/00172): a restart failed in its stop or start phase.
 * Kept per server for the Restart tile and added to the bell; no toast (background events never toast, DSM-00173).
 * Invalid payloads are ignored.
 */
export function applyServerRestartFailed(queryClient: QueryClient, data: unknown): void {
  const parsed = serverRestartFailedEventSchema.safeParse(data);
  if (!parsed.success) {
    return;
  }
  const { serverId, phase, errorCode, message } = parsed.data;
  const failure: ServerRestartFailure = {
    phase,
    errorCode,
    message,
    at: new Date().toISOString(),
  };
  queryClient.setQueryData(serverQueries.restartFailure(serverId).queryKey, failure);
  notifyBackground({
    id: `server.restart.failed:${serverId}`,
    title:
      phase === 'start'
        ? 'The server stopped but did not start again'
        : 'The scheduled restart did not run',
    description:
      phase === 'start'
        ? `${message} Check the launch settings, then start it from the Start tile.`
        : `${message} The server is still running; Force-stop is still available.`,
    severity: 'danger',
  });
}
