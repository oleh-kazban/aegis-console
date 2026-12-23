import { useCallback } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { STEAM_HEALTH_QUERY_KEY } from './useSteamCmdHealth';

export function useInvalidateSteamSettings() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['steam-settings'] });
    void queryClient.invalidateQueries({ queryKey: STEAM_HEALTH_QUERY_KEY });
  }, [queryClient]);
}
