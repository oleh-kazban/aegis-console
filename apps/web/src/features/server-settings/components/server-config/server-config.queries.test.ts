import { QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerDzConfigResponseDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { createQueryClient } from '../../../../core/query/query-client';
import type { QueryErrorHandler } from '../../../../core/query/query-error-handler';

import { serverConfigQueries } from './server-config.queries';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      serverConfig: { getServerDzConfig: vi.fn(), syncServerDzConfig: vi.fn() },
    },
  };
});

const SERVER_ID = '22222222-2222-4222-8222-222222222222';
const synced = { exists: true, content: 'synced' } as unknown as ServerDzConfigResponseDto;
const read = { exists: true, content: 'read' } as unknown as ServerDzConfigResponseDto;

describe('serverConfigQueries.serverDz queryFn', () => {
  const run = () =>
    (
      serverConfigQueries.serverDz(SERVER_ID, () => 'tab-token').queryFn as () => Promise<unknown>
    )();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'error').mockReturnValue('toast-error-id');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('syncs with the session token and returns the sync body without a second GET', async () => {
    vi.mocked(apiClient.serverConfig.syncServerDzConfig).mockResolvedValue(synced);

    await expect(run()).resolves.toBe(synced);

    expect(apiClient.serverConfig.syncServerDzConfig).toHaveBeenCalledWith(SERVER_ID, 'tab-token');
    expect(apiClient.serverConfig.getServerDzConfig).not.toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('falls back to the read-only GET and shows a red toast when the sync fails', async () => {
    vi.mocked(apiClient.serverConfig.syncServerDzConfig).mockRejectedValue(new Error('sync down'));
    vi.mocked(apiClient.serverConfig.getServerDzConfig).mockResolvedValue(read);

    await expect(run()).resolves.toBe(read);

    expect(apiClient.serverConfig.getServerDzConfig).toHaveBeenCalledWith(SERVER_ID, 'tab-token');
    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(showToast.error).toHaveBeenCalledWith(
      'Could not sync serverDZ.cfg',
      expect.any(String),
      undefined,
    );
  });

  it('rejects with the GET error when sync and GET both fail', async () => {
    vi.mocked(apiClient.serverConfig.syncServerDzConfig).mockRejectedValue(new Error('sync down'));
    vi.mocked(apiClient.serverConfig.getServerDzConfig).mockRejectedValue(new Error('read down'));

    await expect(run()).rejects.toThrow('read down');
  });

  it('shows at most one red toast across the whole retry sequence when sync and GET both fail', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(apiClient.serverConfig.syncServerDzConfig).mockRejectedValue(
        new Error('sync down'),
      );
      vi.mocked(apiClient.serverConfig.getServerDzConfig).mockRejectedValue(new Error('read down'));
      const client = createQueryClient({
        onQueryError: vi.fn(),
        onRequestSucceeded: vi.fn(),
      } as unknown as QueryErrorHandler);
      const observer = new QueryObserver(
        client,
        serverConfigQueries.serverDz(SERVER_ID, () => 'tab-token'),
      );
      const unsubscribe = observer.subscribe(() => undefined);

      await vi.advanceTimersByTimeAsync(10_000);

      expect(observer.getCurrentResult().status).toBe('error');
      expect(vi.mocked(showToast.error).mock.calls.length).toBeLessThanOrEqual(1);
      unsubscribe();
      client.clear();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the card-owned error display: the query suppresses its own error toast', () => {
    expect(serverConfigQueries.serverDz(SERVER_ID, () => 't').meta).toEqual({
      suppressErrorToast: true,
    });
  });
});
