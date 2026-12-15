import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, HttpClient } from './http-client';

function fileResponse(): Response {
  return new Response('log body', {
    status: 200,
    headers: { 'content-disposition': 'attachment; filename="a.RPT"' },
  });
}

function errorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ message }), { status });
}

describe('HttpClient.getBlob (log downloads)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds the URL from the base URL and the endpoint', () => {
    expect(new HttpClient({ baseUrl: 'https://api.local' }).buildUrl('/x?a=1')).toBe(
      'https://api.local/x?a=1',
    );
  });

  it('returns the blob and the content disposition header', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(fileResponse());
    const client = new HttpClient({ baseUrl: 'https://api.local' });

    const result = await client.getBlob('/dl');

    expect(await result.blob.text()).toBe('log body');
    expect(result.contentDisposition).toBe('attachment; filename="a.RPT"');
  });

  it('throws an ApiError with the server message on a failed download', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(errorResponse(404, 'No such file'));
    const client = new HttpClient();

    await expect(client.getBlob('/dl')).rejects.toMatchObject({
      status: 404,
      message: 'No such file',
    });
  });

  it('refreshes the token on 401 and retries the download once', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(errorResponse(401, 'expired'))
      .mockResolvedValueOnce(fileResponse());
    const refresh = vi.fn().mockResolvedValue('new-token');
    const client = new HttpClient({ onRefreshToken: refresh });

    const result = await client.getBlob('/dl');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(client.getToken()).toBe('new-token');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.contentDisposition).toBe('attachment; filename="a.RPT"');
  });

  it('throws the 401 error when the refresh gives no token', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(errorResponse(401, 'expired'));
    const client = new HttpClient({ onRefreshToken: () => Promise.resolve(null) });

    const error: unknown = await client.getBlob('/dl').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, message: 'expired' });
  });

  it('does not retry a second 401', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(errorResponse(401, 'expired'))
      .mockResolvedValueOnce(errorResponse(401, 'still expired'));
    const client = new HttpClient({ onRefreshToken: () => Promise.resolve('t') });

    await expect(client.getBlob('/dl')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses a refresh handler set after construction', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(errorResponse(401, 'expired'))
      .mockResolvedValueOnce(fileResponse());
    const client = new HttpClient();
    client.setOnRefreshToken(() => Promise.resolve('late-token'));

    await client.getBlob('/dl');

    expect(client.getToken()).toBe('late-token');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
