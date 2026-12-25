import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { serverQueryKeys } from '../../core/server/server.queries';
import { worldQueryKeys } from '../world/world.queries';

import { invalidateModuleState } from './module-cache';

describe('invalidateModuleState', () => {
  it('marks the module list and the tactical map of that server only as stale', async () => {
    const queryClient = new QueryClient();
    const own = [serverQueryKeys.modules('a'), worldQueryKeys.tactical('a')];
    const others = [
      serverQueryKeys.modules('b'),
      worldQueryKeys.tactical('b'),
      serverQueryKeys.detail('a'),
    ];
    for (const key of [...own, ...others]) queryClient.setQueryData(key, {});

    await invalidateModuleState(queryClient, 'a');

    for (const key of own) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    for (const key of others) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  });
});
