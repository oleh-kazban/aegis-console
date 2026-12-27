import { useCallback } from 'react';

import { useQueryClient } from '@tanstack/react-query';

export const operatorsQueryKeys = {
  all: ['operators'] as const,
  list: () => ['operators', 'list'] as const,
  sessions: (id: string) => ['operators', id, 'sessions'] as const,
};

/** Refetches the list and any open session list, after success and failure alike. */
export function useInvalidateOperators() {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: operatorsQueryKeys.all }),
    [queryClient],
  );
}
