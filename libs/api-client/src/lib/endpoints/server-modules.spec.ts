import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../index';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const ITEM = { id: 'expansion-ai', state: 'off', detected: true, active: false } as const;

function mockJsonFetch(payload: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('Server modules endpoint (libs/api-client)', () => {
  const api = createApiClient({ baseUrl: 'https://test-server' });
  const url = `https://test-server/api/v1/servers/${SERVER_ID}/modules`;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists the modules of a server with GET', async () => {
    const fetchSpy = mockJsonFetch({ modules: [ITEM] });

    await expect(api.serverModules.list(SERVER_ID)).resolves.toEqual({ modules: [ITEM] });
    expect(fetchSpy).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'GET' }));
  });

  it('sets a module state with PUT', async () => {
    const fetchSpy = mockJsonFetch(ITEM);

    await expect(
      api.serverModules.setState(SERVER_ID, 'expansion-ai', { state: 'off' }),
    ).resolves.toEqual(ITEM);
    expect(fetchSpy).toHaveBeenCalledWith(
      `${url}/expansion-ai`,
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ state: 'off' }) }),
    );
  });
});
