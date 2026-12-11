import { describe, expect, it, vi } from 'vitest';

import { type A2sInfo, A2sQueryError } from './a2s-info';
import { ServerQueryService } from './server-query.service';

const INFO: A2sInfo = {
  name: 'Namalsk',
  map: 'namalsk',
  players: 3,
  maxPlayers: 60,
  bots: 0,
  version: '1.26.158',
  passwordProtected: false,
  vac: true,
  keywords: '',
  rttMs: 4,
};
const running = { id: 's1', status: 'running', queryPort: 27016 } as const;

function setup(query = vi.fn().mockResolvedValue(INFO)) {
  let time = 1_000_000;
  const service = new ServerQueryService({ query, now: () => time, ttlMs: 5000 });
  return { service, query, advance: (ms: number) => (time += ms) };
}

describe('ServerQueryService', () => {
  it('queries the local query port and returns the info with its time', async () => {
    const { service, query } = setup();

    const result = await service.get(running);

    expect(query).toHaveBeenCalledWith({ host: '127.0.0.1', port: 27016 });
    expect(result).toEqual({
      available: true,
      info: INFO,
      queriedAt: new Date(1_000_000).toISOString(),
    });
  });

  it.each(['stopped', 'starting', 'stopping', 'failed'] as const)(
    'does not query a server that is %s',
    async status => {
      const { service, query } = setup();

      expect(await service.get({ ...running, status })).toEqual({
        available: false,
        reason: 'not-running',
      });
      expect(query).not.toHaveBeenCalled();
    },
  );

  it('reuses an answer for the cache time, then asks again', async () => {
    const { service, query, advance } = setup();

    await service.get(running);
    advance(4999);
    await service.get(running);
    expect(query).toHaveBeenCalledTimes(1);

    advance(2);
    await service.get(running);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('shares one query between callers that arrive together', async () => {
    const { service, query } = setup();

    const results = await Promise.all([service.get(running), service.get(running)]);

    expect(query).toHaveBeenCalledTimes(1);
    expect(results[0]).toBe(results[1]);
  });

  it('asks again when the query port changed, and after the server stopped', async () => {
    const { service, query } = setup();

    await service.get(running);
    await service.get({ ...running, queryPort: 27017 });
    await service.get({ ...running, status: 'stopped' });
    await service.get({ ...running, queryPort: 27017 });

    expect(query).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['TIMEOUT', 'timeout'],
    ['UNREACHABLE', 'unreachable'],
    ['BAD_RESPONSE', 'bad-response'],
  ] as const)('maps a %s failure to the %s state, and caches it too', async (code, reason) => {
    const query = vi.fn().mockRejectedValue(new A2sQueryError(code, 'down'));
    const { service } = setup(query);

    expect(await service.get(running)).toEqual({ available: false, reason });
    await service.get(running);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('lets an unexpected error through, and does not cache it', async () => {
    const query = vi.fn().mockRejectedValueOnce(new TypeError('bug')).mockResolvedValue(INFO);
    const { service } = setup(query);

    await expect(service.get(running)).rejects.toThrow('bug');
    const second = await service.get(running);

    expect(second.available).toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('forgets expired entries of other servers', async () => {
    const { service, query, advance } = setup();

    await service.get(running);
    advance(6000);
    await service.get({ ...running, id: 's2' }); // sweeps the expired entry of s1
    await service.get(running);

    expect(query).toHaveBeenCalledTimes(3);
  });
});
