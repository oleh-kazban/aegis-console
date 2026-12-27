import { describe, expect, it, vi } from 'vitest';

import type { HttpClient } from '../http-client';

import { createOperatorsEndpoint } from './operators';

describe('Operators Endpoint Client', () => {
  const client: HttpClient = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  const api = createOperatorsEndpoint(client);
  const base = '/api/v1/operators';

  it.each([
    ['list', () => api.list(), 'get', base],
    ['create', () => api.create({ username: 'helper' }), 'post', base],
    ['setDisabled', () => api.setDisabled('a', { disabled: true }), 'patch', `${base}/a`],
    ['resetPassword', () => api.resetPassword('a'), 'post', `${base}/a/reset-password`],
    ['listSessions', () => api.listSessions('a'), 'get', `${base}/a/sessions`],
    ['revokeSession', () => api.revokeSession('a', 's'), 'delete', `${base}/a/sessions/s`],
    ['revokeSessions', () => api.revokeSessions('a'), 'post', `${base}/a/revoke-sessions`],
    ['remove', () => api.remove('a'), 'delete', `${base}/a`],
  ] as const)('%s calls its route', async (_name, call, method, url) => {
    await call();

    expect(vi.mocked(client[method]).mock.lastCall?.[0]).toBe(url);
  });

  it('sends the username and the disabled flag as the body', async () => {
    await api.create({ username: 'helper' });
    await api.setDisabled('a', { disabled: true });

    expect(vi.mocked(client.post).mock.lastCall?.[2]).toEqual({ username: 'helper' });
    expect(vi.mocked(client.patch).mock.lastCall?.[2]).toEqual({ disabled: true });
  });
});
