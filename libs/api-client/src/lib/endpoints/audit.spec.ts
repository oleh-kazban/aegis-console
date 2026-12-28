import { describe, expect, it, vi } from 'vitest';

import { auditFiltersResponseSchema, auditListResponseSchema } from '@aegis/api-contracts';

import type { HttpClient } from '../http-client';

import { createAuditEndpoint } from './audit';

describe('Audit Endpoint Client', () => {
  const client: HttpClient = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  const api = createAuditEndpoint(client);

  it('lists without a query string by default', async () => {
    await api.list();

    expect(client.get).toHaveBeenLastCalledWith('/api/v1/audit', auditListResponseSchema);
  });

  it('sends the page and filters and leaves out unset ones', async () => {
    await api.list({ page: 2, actor: 'user:a&b', serverId: undefined, failedSignIns: 'false' });

    expect(client.get).toHaveBeenLastCalledWith(
      '/api/v1/audit?page=2&actor=user%3Aa%26b&failedSignIns=false',
      auditListResponseSchema,
    );
  });

  it('reads the filter options', async () => {
    await api.filters();

    expect(client.get).toHaveBeenLastCalledWith(
      '/api/v1/audit/filters',
      auditFiltersResponseSchema,
    );
  });
});
