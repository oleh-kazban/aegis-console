import { type QueryClient, queryOptions } from '@tanstack/react-query';

import { api, moduleQueryKey } from '@aegis/module-api/web';

import { createWorldApi } from './api';

export const worldApi = createWorldApi(api);

export const worldQueryKeys = {
  all: ['world'] as const,
  mapPacks: () => [...worldQueryKeys.all, 'map-packs'] as const,
  landmarks: (mapId: string) => [...worldQueryKeys.all, 'landmarks', mapId] as const,
  tactical: (serverId: string) => moduleQueryKey(serverId, 'world', 'tactical'),
  loot: (serverId: string) => moduleQueryKey(serverId, 'world', 'loot'),
};

/** Refreshes all cached world data: the pack queries and every server's module data. */
export function invalidateWorld(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[0] === 'world' || (queryKey[0] === 'module-data' && queryKey[2] === 'world'),
  });
}

export const worldQueries = {
  mapPacks: () =>
    queryOptions({
      queryKey: worldQueryKeys.mapPacks(),
      queryFn: () => worldApi.list(),
      staleTime: 60_000,
    }),

  landmarks: (mapId: string) =>
    queryOptions({
      queryKey: worldQueryKeys.landmarks(mapId),
      queryFn: () => worldApi.getLandmarks(mapId),
      enabled: mapId.length > 0,
      staleTime: 5 * 60_000,
    }),

  tactical: (serverId: string) =>
    queryOptions({
      queryKey: worldQueryKeys.tactical(serverId),
      queryFn: () => worldApi.getServerTactical(serverId),
      enabled: serverId.length > 0,
      refetchInterval: 15_000,
    }),

  loot: (serverId: string) =>
    queryOptions({
      queryKey: worldQueryKeys.loot(serverId),
      queryFn: () => worldApi.getServerLoot(serverId),
      enabled: serverId.length > 0,
      staleTime: 60_000,
    }),
};
