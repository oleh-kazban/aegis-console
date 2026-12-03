import type { QueryClient } from '@tanstack/react-query';

import { serverStopFailedEventSchema } from '@aegis/api-contracts';

import { notifyBackground } from '../notifications/notify';
import { serverQueries, type ServerStopFailure } from '../server/server.queries';

/**
 * Applies `server.stop.failed` (DSM-00167/00171): a scheduled stop came due but could not run.
 * The failure is kept per server for the Stop tile to show and added to the bell; no toast
 * (background events never toast, DSM-00173). Invalid payloads are ignored.
 */
export function applyServerStopFailed(queryClient: QueryClient, data: unknown): void {
  const parsed = serverStopFailedEventSchema.safeParse(data);
  if (!parsed.success) {
    return;
  }
  const { serverId, errorCode, message } = parsed.data;
  const failure: ServerStopFailure = { errorCode, message, at: new Date().toISOString() };
  queryClient.setQueryData(serverQueries.stopFailure(serverId).queryKey, failure);
  notifyBackground({
    id: `server.stop.failed:${serverId}`,
    title: 'The scheduled stop did not run',
    description: `${message} The server is still running; Force-stop is still available.`,
    severity: 'danger',
  });
}
