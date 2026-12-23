import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import {
  MOD_LOAD_TARGET,
  type ServerModDto,
  type WorkshopResolvedItemDto,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { TASKS_QUERY_KEY } from '../../../../core/realtime/task-progress.realtime';

import { useWorkshopSearch } from './useWorkshopSearch';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      steam: { ...actual.apiClient.steam, getHealth: vi.fn() },
      mods: {
        ...actual.apiClient.mods,
        searchWorkshop: vi.fn(),
        batchAdd: vi.fn(),
        downloadBatch: vi.fn(),
      },
    },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';

const item: WorkshopResolvedItemDto = {
  workshopId: '1559212036',
  name: 'CF',
  suggestedFolderName: '@CF',
  shortDescription: null,
  previewUrl: null,
  sizeBytes: 1024,
  remoteUpdatedAt: null,
};

describe('useWorkshopSearch install after add', () => {
  const onClose = vi.fn();
  let client: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(showToast, 'error').mockReturnValue('err');
    vi.mocked(apiClient.steam.getHealth).mockResolvedValue({
      status: 'ready',
      configuredPath: 'x',
      resolvedPath: 'x',
      workshopPathConfigured: true,
      reason: null,
      checkedAt: '2026-11-10T10:00:00.000Z',
    });
    vi.mocked(apiClient.mods.downloadBatch).mockResolvedValue({} as never);
    vi.mocked(apiClient.mods.searchWorkshop).mockResolvedValue({
      items: [item],
      total: 1,
      page: 1,
      pageSize: 10,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const setup = async () => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const hook = renderHook(
      () =>
        useWorkshopSearch({
          serverId: SERVER_ID,
          installedWorkshopIds: new Set<string>(),
          loadTarget: MOD_LOAD_TARGET.CLIENT_SERVER,
          onClose,
        }),
      { wrapper },
    );
    await waitFor(() => expect(hook.result.current.isWorkshopReady).toBe(true));
    act(() => hook.result.current.handleSearch(1));
    await waitFor(() => expect(hook.result.current.searchResult).not.toBeNull());
    act(() => hook.result.current.toggleItem(item.workshopId));
    return hook;
  };

  it('downloads the added mods as a selected set and refreshes the task list', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [{ id: 'a' }, { id: 'b' }] as ServerModDto[],
      mods: [],
      skippedCount: 0,
    } as never);
    const { result } = await setup();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    act(() => result.current.handleBatchAdd());

    await waitFor(() =>
      expect(apiClient.mods.downloadBatch).toHaveBeenCalledWith(SERVER_ID, {
        scope: 'selected',
        modIds: ['a', 'b'],
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: TASKS_QUERY_KEY }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('skips the download when the operator turned install off', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [{ id: 'a' }] as ServerModDto[],
      mods: [],
      skippedCount: 0,
    } as never);
    const { result } = await setup();
    act(() => result.current.setInstallAfterAdd(false));

    act(() => result.current.handleBatchAdd());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiClient.mods.downloadBatch).not.toHaveBeenCalled();
  });

  it('does not download when every selected mod was skipped', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [],
      mods: [],
      skippedCount: 1,
    } as never);
    const { result } = await setup();

    act(() => result.current.handleBatchAdd());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiClient.mods.downloadBatch).not.toHaveBeenCalled();
  });

  it('raises an error toast when the follow-up download fails but the add still succeeds', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [{ id: 'a' }] as ServerModDto[],
      mods: [],
      skippedCount: 0,
    } as never);
    vi.mocked(apiClient.mods.downloadBatch).mockRejectedValueOnce(new Error('steam down'));
    const { result } = await setup();

    act(() => result.current.handleBatchAdd());

    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Failed to Start Mod Download',
        'steam down',
        undefined,
      ),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
