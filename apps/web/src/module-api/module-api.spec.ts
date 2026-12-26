import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { apiClient } from '@aegis/api-client';

import * as entry from './index';

afterEach(() => {
  vi.restoreAllMocks();
  apiClient.client.setOnRefreshToken(null);
});

const schema = z.object({ ok: z.boolean() });

describe('the web entry api', () => {
  it('hands a module the request methods and no token or URL access', () => {
    expect(Object.keys(entry.api).sort()).toEqual([
      'delete',
      'get',
      'getBlob',
      'patch',
      'post',
      'postBinary',
      'put',
    ]);
    expect(Object.keys(entry)).not.toContain('apiClient');
  });

  it('refreshes an expired session and repeats the request, as core pages do', async () => {
    const refresh = vi.fn(async () => 'fresh');
    apiClient.client.setOnRefreshToken(refresh);
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ message: 'expired' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));

    await expect(entry.api.get('/api/v1/modules/x/y', schema)).resolves.toEqual({ ok: true });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  const calls = {
    get: (url: string) => entry.api.get(url, schema),
    post: (url: string) => entry.api.post(url, schema, {}),
    put: (url: string) => entry.api.put(url, schema, {}),
    patch: (url: string) => entry.api.patch(url, schema, {}),
    delete: (url: string) => entry.api.delete(url, schema),
    postBinary: (url: string) =>
      entry.api.postBinary(url, schema, {
        body: new Blob(['x']),
        contentType: 'application/octet-stream',
      }),
    getBlob: (url: string) => entry.api.getBlob(url),
  };

  describe.each(Object.entries(calls))('%s', (_method, call) => {
    it.each([
      'https://evil.example/api/v1/x',
      '//evil.example/api/v1/x',
      '\\\\evil.example/api/v1/x',
    ])('rejects the other origin %s without a request', async url => {
      const fetch = vi.spyOn(globalThis, 'fetch');

      await expect(call(url)).rejects.toThrow('origin');

      expect(fetch).not.toHaveBeenCalled();
    });

    it('sends a request to this origin', async () => {
      const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true }));

      await call('/api/v1/modules/x/y');

      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });

  it('keys module data under the server', () => {
    expect(entry.moduleQueryKey('s', 'x', 1)).toEqual(['module-data', 's', 'x', 1]);
    expect(entry.moduleQueryKey('s')).toEqual(['module-data', 's']);
  });
});
