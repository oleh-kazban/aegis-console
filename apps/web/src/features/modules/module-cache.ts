import type { QueryClient } from '@tanstack/react-query';

// Direct paths: the core barrel would create an import cycle (pnpm check:cycles).
import { serverQueryKeys } from '../../core/server/server.queries';
import { worldQueryKeys } from '../world/world.queries';

/** Reloads what depends on which modules are active: the module list and the tactical map. */
export function invalidateModuleState(
  queryClient: QueryClient,
  serverId: string,
): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.modules(serverId) }),
    queryClient.invalidateQueries({ queryKey: worldQueryKeys.tactical(serverId) }),
  ]);
}
