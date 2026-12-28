import { keepPreviousData, queryOptions } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { AuditQueryDto } from '@aegis/api-contracts';

// The page shows its own error state, and loads again each time it is opened.
const shared = { meta: { suppressErrorToast: true }, refetchOnMount: 'always' } as const;

export const auditQueries = {
  list: (query: AuditQueryDto) =>
    queryOptions({
      ...shared,
      queryKey: ['audit', 'list', query] as const,
      queryFn: () => apiClient.audit.list(query),
      placeholderData: keepPreviousData,
    }),
  filters: () =>
    queryOptions({
      ...shared,
      queryKey: ['audit', 'filters'] as const,
      queryFn: () => apiClient.audit.filters(),
    }),
};
