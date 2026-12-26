import type { QueryClient } from '@tanstack/react-query';

import { serverQueryKeys } from '@aegis/web/core';

import { moduleQueryKey } from '../../core/modules/module-query-key';
import { invalidateModuleState } from '../modules/module-cache';

import { serverConfigQueryKeys } from './components/server-config/server-config.queries';

/**
 * Reloads everything that depends on a saved server: list, detail, serverDZ.cfg and revisions, and
 * the module list and tactical map, because module detection reads the install path.
 */
export function invalidateServerChanged(
  queryClient: QueryClient,
  serverId: string,
): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.list() }),
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.detail(serverId) }),
    queryClient.invalidateQueries({ queryKey: serverConfigQueryKeys.server(serverId) }),
    invalidateModuleState(queryClient, serverId),
  ]);
}

/** Drops the cached queries of a deleted server without refetching them. */
export function removeServerQueries(queryClient: QueryClient, serverId: string): void {
  queryClient.removeQueries({ queryKey: serverQueryKeys.detail(serverId) });
  queryClient.removeQueries({ queryKey: serverQueryKeys.launchCommand(serverId) });
  queryClient.removeQueries({ queryKey: serverQueryKeys.modules(serverId) });
  queryClient.removeQueries({ queryKey: moduleQueryKey(serverId) });
  queryClient.removeQueries({ queryKey: serverConfigQueryKeys.server(serverId) });
}
