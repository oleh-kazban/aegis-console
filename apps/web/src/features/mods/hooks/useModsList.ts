import { useMemo } from 'react';

import { useQuery } from '@tanstack/react-query';

import { modsQueries } from '../mods.queries';

export function useModsList(serverId: string) {
  const {
    data: modsResponse,
    isLoading,
    error,
  } = useQuery({
    ...modsQueries.list(serverId),
    enabled: Boolean(serverId),
  });

  const mods = useMemo(() => modsResponse?.mods ?? [], [modsResponse]);

  const installedWorkshopIds = useMemo(
    () => new Set(mods.map(m => m.workshopId).filter((id): id is string => Boolean(id))),
    [mods],
  );

  const hasWorkshopMods = useMemo(
    () => mods.some(m => m.sourceType === 'workshop' && Boolean(m.workshopId)),
    [mods],
  );

  return { modsResponse, mods, installedWorkshopIds, hasWorkshopMods, isLoading, error };
}
