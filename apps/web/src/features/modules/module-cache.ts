import type { QueryClient } from '@tanstack/react-query';

// Direct paths: the core barrel would create an import cycle (pnpm check:cycles).
import { moduleQueryKey } from '../../core/modules/module-query-key';
import { serverQueryKeys } from '../../core/server/server.queries';
import { worldQueryKeys } from '../world/world.queries';

/** Reloads what depends on which modules are active: the list, module data and the tactical map. */
export function invalidateModuleState(
  queryClient: QueryClient,
  serverId: string,
): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.modules(serverId) }),
    queryClient.invalidateQueries({ queryKey: moduleQueryKey(serverId) }),
    queryClient.invalidateQueries({ queryKey: worldQueryKeys.tactical(serverId) }),
  ]);
}
