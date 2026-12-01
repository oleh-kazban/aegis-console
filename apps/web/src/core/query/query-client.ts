import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { createQueryErrorHandler, type QueryErrorHandler } from './query-error-handler';

export const queryErrorHandler = createQueryErrorHandler();

export function createQueryClient(handler: QueryErrorHandler = queryErrorHandler): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: handler.onQueryError,
      onSuccess: handler.onRequestSucceeded,
    }),
    mutationCache: new MutationCache({ onSuccess: handler.onRequestSucceeded }),
    defaultOptions: {
      queries: {
        staleTime: 1000 * 30, // 30 seconds
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export const queryClient = createQueryClient();
