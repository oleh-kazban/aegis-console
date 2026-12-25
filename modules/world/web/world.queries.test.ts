// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { moduleQueryKey } from '@aegis/module-api/web';

import { invalidateWorld, worldApi, worldQueries, worldQueryKeys } from './world.queries';

import '@aegis/module-api/web/testing';

type Ctx = Parameters<NonNullable<ReturnType<typeof worldQueries.mapPacks>['queryFn']>>[0];
const run = (q: { queryFn?: unknown }) => (q.queryFn as (c: Ctx) => unknown)({} as Ctx);

afterEach(() => vi.restoreAllMocks());

describe('invalidateWorld', () => {
  it('reaches the pack queries and every server module query, so one call covers them all', async () => {
    const client = new QueryClient();
    const keys = [
      worldQueryKeys.mapPacks(),
      worldQueryKeys.landmarks('m'),
      worldQueryKeys.tactical('s'),
      worldQueryKeys.loot('other'),
    ];
    for (const key of keys) client.setQueryData(key, {});

    await invalidateWorld(client);

    expect(keys.map(key => client.getQueryState(key)?.isInvalidated)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it('leaves other modules and core queries alone', async () => {
    const client = new QueryClient();
    const keys = [moduleQueryKey('s', 'expansion-ai', 'tactical'), ['servers']];
    for (const key of keys) client.setQueryData(key, {});

    await invalidateWorld(client);

    expect(keys.map(key => client.getQueryState(key)?.isInvalidated)).toEqual([false, false]);
  });

  it('keys the per-server data under the module key, which core refreshes', () => {
    expect(worldQueryKeys.tactical('s')).toEqual(moduleQueryKey('s', 'world', 'tactical'));
    expect(worldQueryKeys.loot('s')).toEqual(moduleQueryKey('s', 'world', 'loot'));
  });
});

describe('worldQueries', () => {
  it('lists map packs through the api client', () => {
    const spy = vi.spyOn(worldApi, 'list').mockResolvedValue({ maps: [] });
    run(worldQueries.mapPacks());
    expect(spy).toHaveBeenCalledWith();
  });

  it('loads landmarks of the map, and is disabled without a map id', () => {
    const spy = vi.spyOn(worldApi, 'getLandmarks').mockResolvedValue({ mapId: 'm', landmarks: [] });
    const q = worldQueries.landmarks('m');
    run(q);
    expect(spy).toHaveBeenCalledWith('m');
    expect(q.enabled).toBe(true);
    expect(worldQueries.landmarks('').enabled).toBe(false);
  });

  it('loads tactical data for the server, polls it, and is disabled without a server id', () => {
    const spy = vi.spyOn(worldApi, 'getServerTactical').mockResolvedValue({} as never);
    const q = worldQueries.tactical('srv');
    run(q);
    expect(spy).toHaveBeenCalledWith('srv');
    expect(q.refetchInterval).toBe(15_000);
    expect(worldQueries.tactical('').enabled).toBe(false);
  });

  it('loads loot data for the server, and is disabled without a server id', () => {
    const spy = vi.spyOn(worldApi, 'getServerLoot').mockResolvedValue({} as never);
    run(worldQueries.loot('srv'));
    expect(spy).toHaveBeenCalledWith('srv');
    expect(worldQueries.loot('').enabled).toBe(false);
  });
});
