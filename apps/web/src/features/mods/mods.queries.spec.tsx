import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { moduleQueryKey } from '../../core/modules/module-query-key';
import { serverQueryKeys } from '../../core/server/server.queries';

import { modsQueryKeys, useInvalidateMods } from './mods.queries';

describe('useInvalidateMods', () => {
  it('refreshes module detection and the map of that server with the mod list', () => {
    const queryClient = new QueryClient();
    const own = [
      modsQueryKeys.list('a'),
      serverQueryKeys.modules('a'),
      moduleQueryKey('a', 'world', 'tactical'),
    ];
    const other = serverQueryKeys.modules('b');
    for (const key of [...own, other]) queryClient.setQueryData(key, {});
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    renderHook(() => useInvalidateMods('a'), { wrapper }).result.current();

    for (const key of own) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(other)?.isInvalidated).toBe(false);
  });
});
