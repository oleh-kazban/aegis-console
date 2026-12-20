import { queryOptions } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';

export const worldQueryKeys = {
  all: ['world'] as const,
  mapPacks: () => [...worldQueryKeys.all, 'map-packs'] as const,
  landmarks: (mapId: string) => [...worldQueryKeys.all, 'landmarks', mapId] as const,
  tactical: (serverId: string) => [...worldQueryKeys.all, 'tactical', serverId] as const,
  loot: (serverId: string) => [...worldQueryKeys.all, 'loot', serverId] as const,
};

export const worldQueries = {
  mapPacks: () =>
    queryOptions({
      queryKey: worldQueryKeys.mapPacks(),
      queryFn: () => apiClient.maps.list(),
      staleTime: 60_000,
    }),

  landmarks: (mapId: string) =>
    queryOptions({
      queryKey: worldQueryKeys.landmarks(mapId),
      queryFn: () => apiClient.maps.getLandmarks(mapId),
      enabled: mapId.length > 0,
      staleTime: 5 * 60_000,
    }),

  tactical: (serverId: string) =>
    queryOptions({
      queryKey: worldQueryKeys.tactical(serverId),
      queryFn: () => apiClient.maps.getServerTactical(serverId),
      enabled: serverId.length > 0,
      refetchInterval: 15_000,
    }),

  loot: (serverId: string) =>
    queryOptions({
      queryKey: worldQueryKeys.loot(serverId),
      queryFn: () => apiClient.maps.getServerLoot(serverId),
      enabled: serverId.length > 0,
      staleTime: 60_000,
    }),
};
