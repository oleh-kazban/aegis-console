import { useQuery } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { SteamCmdHealthDto } from '@aegis/api-contracts';

export const STEAM_HEALTH_QUERY_KEY = ['steam-health'] as const;

export function useSteamCmdHealth() {
  const query = useQuery<SteamCmdHealthDto>({
    queryKey: STEAM_HEALTH_QUERY_KEY,
    queryFn: () => apiClient.steam.getHealth(),
    staleTime: 60_000,
  });

  const health = query.data;
  const isReady = health?.status === 'ready';
  const isWorkshopReady = isReady && Boolean(health?.workshopPathConfigured);

  return {
    ...query,
    health,
    isReady,
    isWorkshopReady,
  };
}
