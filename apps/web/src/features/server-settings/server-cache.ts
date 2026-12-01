import type { QueryClient } from '@tanstack/react-query';

import { serverQueryKeys } from '@aegis/web/core';

import { serverConfigQueryKeys } from './components/server-config/server-config.queries';

/** Reloads everything that depends on a saved server (list, detail, serverDZ.cfg and revisions). */
export function invalidateServerChanged(
  queryClient: QueryClient,
  serverId: string,
): Promise<void[]> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.list() }),
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.detail(serverId) }),
    queryClient.invalidateQueries({ queryKey: serverConfigQueryKeys.server(serverId) }),
  ]);
}

/** Drops the cached queries of a deleted server without refetching them. */
export function removeServerQueries(queryClient: QueryClient, serverId: string): void {
  queryClient.removeQueries({ queryKey: serverQueryKeys.detail(serverId) });
  queryClient.removeQueries({ queryKey: serverQueryKeys.launchCommand(serverId) });
  queryClient.removeQueries({ queryKey: serverConfigQueryKeys.server(serverId) });
}
