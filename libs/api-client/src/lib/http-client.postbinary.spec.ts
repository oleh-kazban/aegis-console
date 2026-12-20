import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ApiError, HttpClient } from './http-client';

const okSchema = z.object({ ok: z.boolean() });

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('HttpClient.postBinary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('POSTs the raw body with the given content type', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ ok: true }));
    const client = new HttpClient({ baseUrl: 'https://api.local' });
    const body = new Uint8Array([1, 2, 3]);

    const result = await client.postBinary('/up', okSchema, {
      body,
      contentType: 'application/zip',
    });

    expect(result).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.local/up');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(body);
    expect(new Headers(init?.headers).get('content-type')).toBe('application/zip');
  });

  it('merges extra headers and keeps the auth token', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ ok: true }));
    const client = new HttpClient({ baseUrl: 'https://api.local' });
    client.setToken('tok');

    await client.postBinary('/up', okSchema, {
      body: new Uint8Array([1]),
      contentType: 'application/zip',
      headers: { 'X-Test': 'yes' },
    });

    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get('x-test')).toBe('yes');
    expect(headers.get('content-type')).toBe('application/zip');
    expect(headers.get('authorization')).toBe('Bearer tok');
  });

  it('maps an error response to an ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ message: 'bad zip', errorCode: 'MAP_PACK_INVALID' }, 400),
    );
    const client = new HttpClient({ baseUrl: 'https://api.local' });

    const failure = client.postBinary('/up', okSchema, {
      body: new Uint8Array([1]),
      contentType: 'application/zip',
    });

    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({ status: 400, message: 'bad zip' });
  });
});
