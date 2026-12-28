import {
  type AuditFiltersResponseDto,
  auditFiltersResponseSchema,
  type AuditListResponseDto,
  auditListResponseSchema,
  type AuditQueryDto,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

export function createAuditEndpoint(client: HttpClient) {
  return {
    list: (query: AuditQueryDto = {}): Promise<AuditListResponseDto> => {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) search.set(key, String(value));
      }
      const qs = search.toString();
      const suffix = qs ? `?${qs}` : '';
      return client.get(`/api/v1/audit${suffix}`, auditListResponseSchema);
    },

    filters: (): Promise<AuditFiltersResponseDto> =>
      client.get('/api/v1/audit/filters', auditFiltersResponseSchema),
  };
}
