import { createElement, type ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { staticDocQueryKeys, useStaticDoc } from '../../features/faq/useStaticDoc';
import { serverConfigQueries } from '../../features/server-settings/components/server-config/server-config.queries';
import { serverQueries } from '../server/server.queries';

const ID = '22222222-2222-4222-8222-222222222222';
const suppressed = { suppressErrorToast: true };

describe('queries that handle their own failure opt out of the toast', () => {
  it.each([
    ['serverQueries.launchCommand', serverQueries.launchCommand(ID).meta],
    ['serverQueries.restartSchedules', serverQueries.restartSchedules(ID).meta],
    ['serverConfigQueries.serverDz', serverConfigQueries.serverDz(ID, () => 't').meta],
    ['serverConfigQueries.revisions', serverConfigQueries.revisions(ID).meta],
    ['serverConfigQueries.revision', serverConfigQueries.revision(ID, 'rev-1').meta],
  ])('%s sets suppressErrorToast', (_name, meta) => {
    expect(meta).toEqual(suppressed);
  });

  it.each([
    ['serverQueries.list', serverQueries.list().meta],
    // The maintenance page reads this query and shows no error text of its own.
    ['serverQueries.detail', serverQueries.detail(ID).meta],
  ])('%s keeps the default toast', (_name, meta) => {
    expect(meta?.suppressErrorToast).not.toBe(true);
  });

  describe('useStaticDoc', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('sets suppressErrorToast on the documentation query', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('# Doc', { status: 200 }));
      const queryClient = new QueryClient();
      const wrapper = ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client: queryClient }, children);

      const { result } = renderHook(() => useStaticDoc('faq'), { wrapper });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      const query = queryClient.getQueryCache().find({ queryKey: staticDocQueryKeys.doc('faq') });
      expect(query?.meta).toEqual(suppressed);
    });
  });
});
