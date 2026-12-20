import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';

import { worldQueries, worldQueryKeys } from './world.queries';

type Ctx = Parameters<NonNullable<ReturnType<typeof worldQueries.mapPacks>['queryFn']>>[0];
const run = (q: { queryFn?: unknown }) => (q.queryFn as (c: Ctx) => unknown)({} as Ctx);

afterEach(() => vi.restoreAllMocks());

describe('worldQueryKeys', () => {
  it('nests every key under the world root so one invalidation covers them all', () => {
    for (const key of [
      worldQueryKeys.mapPacks(),
      worldQueryKeys.landmarks('m'),
      worldQueryKeys.tactical('s'),
      worldQueryKeys.loot('s'),
    ]) {
      expect(key[0]).toBe(worldQueryKeys.all[0]);
    }
  });
});

describe('worldQueries', () => {
  it('lists map packs through the api client', () => {
    const spy = vi.spyOn(apiClient.maps, 'list').mockResolvedValue({ maps: [] });
    run(worldQueries.mapPacks());
    expect(spy).toHaveBeenCalledWith();
  });

  it('loads landmarks of the map, and is disabled without a map id', () => {
    const spy = vi
      .spyOn(apiClient.maps, 'getLandmarks')
      .mockResolvedValue({ mapId: 'm', landmarks: [] });
    const q = worldQueries.landmarks('m');
    run(q);
    expect(spy).toHaveBeenCalledWith('m');
    expect(q.enabled).toBe(true);
    expect(worldQueries.landmarks('').enabled).toBe(false);
  });

  it('loads tactical data for the server, polls it, and is disabled without a server id', () => {
    const spy = vi.spyOn(apiClient.maps, 'getServerTactical').mockResolvedValue({} as never);
    const q = worldQueries.tactical('srv');
    run(q);
    expect(spy).toHaveBeenCalledWith('srv');
    expect(q.refetchInterval).toBe(15_000);
    expect(worldQueries.tactical('').enabled).toBe(false);
  });

  it('loads loot data for the server, and is disabled without a server id', () => {
    const spy = vi.spyOn(apiClient.maps, 'getServerLoot').mockResolvedValue({} as never);
    run(worldQueries.loot('srv'));
    expect(spy).toHaveBeenCalledWith('srv');
    expect(worldQueries.loot('').enabled).toBe(false);
  });
});
