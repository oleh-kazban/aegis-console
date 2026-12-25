import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { moduleQueryKey } from '../../core/modules/module-query-key';
import { serverQueryKeys } from '../../core/server/server.queries';
import { removeServerQueries } from '../server-settings/server-cache';
import { worldQueryKeys } from '../world/world.queries';

import { invalidateModuleState } from './module-cache';

describe('invalidateModuleState', () => {
  it('marks the module list, module data and the tactical map of that server only as stale', async () => {
    const queryClient = new QueryClient();
    const own = [
      serverQueryKeys.modules('a'),
      worldQueryKeys.tactical('a'),
      moduleQueryKey('a', 'fake-patrol', 'items'),
    ];
    const others = [
      serverQueryKeys.modules('b'),
      worldQueryKeys.tactical('b'),
      moduleQueryKey('b', 'fake-patrol', 'items'),
      serverQueryKeys.detail('a'),
    ];
    for (const key of [...own, ...others]) queryClient.setQueryData(key, {});

    await invalidateModuleState(queryClient, 'a');

    for (const key of own) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    for (const key of others) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  });
});

describe('removeServerQueries', () => {
  it('drops the module data of the removed server only', () => {
    const queryClient = new QueryClient();
    const own = moduleQueryKey('a', 'fake-patrol', 'items');
    const other = moduleQueryKey('b', 'fake-patrol', 'items');
    for (const key of [own, other]) queryClient.setQueryData(key, {});

    removeServerQueries(queryClient, 'a');

    expect(queryClient.getQueryData(own)).toBeUndefined();
    expect(queryClient.getQueryData(other)).toEqual({});
  });
});
