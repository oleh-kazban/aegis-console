import type { QueryClient } from '@tanstack/react-query';

// Direct paths: the core barrel would create an import cycle (pnpm check:cycles).
import { moduleQueryKey } from '../../core/modules/module-query-key';
import { serverQueryKeys } from '../../core/server/server.queries';

/** Reloads what depends on which modules are active: the list and module data. */
export function invalidateModuleState(
  queryClient: QueryClient,
  serverId: string,
): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.modules(serverId) }),
    queryClient.invalidateQueries({ queryKey: moduleQueryKey(serverId) }),
  ]);
}
