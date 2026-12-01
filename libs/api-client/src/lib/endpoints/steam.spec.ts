import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpClient } from '../http-client';

import { createSteamEndpoint } from './steam';

describe('Steam Endpoint (libs/api-client)', () => {
  let client: HttpClient;
  let steam: ReturnType<typeof createSteamEndpoint>;

  beforeEach(() => {
    client = new HttpClient({ baseUrl: 'https://test-server' });
    steam = createSteamEndpoint(client);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['loginSession', () => steam.loginSession(), '/api/v1/settings/steam/session/login'],
    ['runDiagnostics', () => steam.runDiagnostics(), '/api/v1/settings/steam/diagnostics'],
  ] as const)('gives %s a 120 second limit', async (_name, call, endpoint) => {
    const spy = vi.spyOn(client, 'post').mockResolvedValue(undefined as never);

    await call();

    expect(spy.mock.calls[0][0]).toBe(endpoint);
    expect(spy.mock.calls[0].at(-1)).toEqual({ timeoutMs: 120_000 });
  });

  it('keeps the default limit for a quick call', async () => {
    const spy = vi.spyOn(client, 'post').mockResolvedValue(undefined as never);

    await steam.clearSession();

    expect(spy.mock.calls[0]).toHaveLength(2);
  });
});
