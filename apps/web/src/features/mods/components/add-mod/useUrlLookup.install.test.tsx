import type { ReactNode, SubmitEvent } from 'react';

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

import { useUrlLookup } from './useUrlLookup';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      steam: { ...actual.apiClient.steam, getHealth: vi.fn() },
      mods: {
        ...actual.apiClient.mods,
        lookupWorkshop: vi.fn(),
        add: vi.fn(),
        batchAdd: vi.fn(),
        download: vi.fn(),
        downloadBatch: vi.fn(),
      },
    },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW = '2026-11-10T10:00:00.000Z';

const make = (workshopId: string, name: string): WorkshopResolvedItemDto => ({
  workshopId,
  name,
  suggestedFolderName: `@${name}`,
  shortDescription: null,
  previewUrl: null,
  sizeBytes: 1024,
  remoteUpdatedAt: NOW,
});
const cf = make('1559212036', 'CF');
const cot = make('1564026768', 'COT');

const submit = { preventDefault: vi.fn() } as unknown as SubmitEvent;

describe('useUrlLookup install after add', () => {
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
      checkedAt: NOW,
    });
    vi.mocked(apiClient.mods.download).mockResolvedValue({} as never);
    vi.mocked(apiClient.mods.downloadBatch).mockResolvedValue({} as never);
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
        useUrlLookup({
          serverId: SERVER_ID,
          installedWorkshopIds: new Set<string>(),
          loadTarget: MOD_LOAD_TARGET.CLIENT_SERVER,
          onClose,
        }),
      { wrapper },
    );
    await waitFor(() => expect(hook.result.current.isWorkshopReady).toBe(true));
    return hook;
  };

  const lookup = async (
    result: Awaited<ReturnType<typeof setup>>['result'],
    items: WorkshopResolvedItemDto[],
  ) => {
    vi.mocked(apiClient.mods.lookupWorkshop).mockResolvedValueOnce({
      kind: items.length > 1 ? 'collection' : 'item',
      collectionTitle: null,
      items,
      skippedCount: 0,
    });
    act(() => result.current.setInput('1559212036'));
    act(() => result.current.handleLookup(submit));
    await waitFor(() => expect(result.current.lookupResult).not.toBeNull());
  };

  it('installs by default once SteamCMD and the workshop path are ready', async () => {
    const { result } = await setup();

    expect(result.current.installAfterAdd).toBe(true);
  });

  it('downloads a single added mod and refreshes the task list', async () => {
    vi.mocked(apiClient.mods.add).mockResolvedValueOnce({
      id: 'new-1',
      name: 'CF',
    } as ServerModDto);
    const { result } = await setup();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await lookup(result, [cf]);

    act(() => result.current.handleAddSelected());

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: TASKS_QUERY_KEY }));
    expect(apiClient.mods.download).toHaveBeenCalledWith(SERVER_ID, 'new-1');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('skips the download when the operator turned install off', async () => {
    vi.mocked(apiClient.mods.add).mockResolvedValueOnce({
      id: 'new-1',
      name: 'CF',
    } as ServerModDto);
    const { result } = await setup();
    await lookup(result, [cf]);
    act(() => result.current.setInstallAfterAdd(false));

    act(() => result.current.handleAddSelected());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiClient.mods.download).not.toHaveBeenCalled();
  });

  it('raises an error toast when the follow-up download fails but the add still succeeds', async () => {
    vi.mocked(apiClient.mods.add).mockResolvedValueOnce({
      id: 'new-1',
      name: 'CF',
    } as ServerModDto);
    vi.mocked(apiClient.mods.download).mockRejectedValueOnce(new Error('steam down'));
    const { result } = await setup();
    await lookup(result, [cf]);

    act(() => result.current.handleAddSelected());

    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Failed to Start Mod Download',
        'steam down',
        undefined,
      ),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('downloads the added mods of a batch as a selected set', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [{ id: 'a' }, { id: 'b' }] as ServerModDto[],
      mods: [],
      skippedCount: 0,
    } as never);
    const { result } = await setup();
    await lookup(result, [cf, cot]);

    act(() => result.current.handleAddSelected());

    await waitFor(() =>
      expect(apiClient.mods.downloadBatch).toHaveBeenCalledWith(SERVER_ID, {
        scope: 'selected',
        modIds: ['a', 'b'],
      }),
    );
  });

  it('does not start a batch download when every mod was skipped', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [],
      mods: [],
      skippedCount: 2,
    } as never);
    const { result } = await setup();
    await lookup(result, [cf, cot]);

    act(() => result.current.handleAddSelected());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiClient.mods.downloadBatch).not.toHaveBeenCalled();
  });

  it('raises an error toast when the follow-up batch download fails', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [{ id: 'a' }] as ServerModDto[],
      mods: [],
      skippedCount: 0,
    } as never);
    vi.mocked(apiClient.mods.downloadBatch).mockRejectedValueOnce(new Error('steam down'));
    const { result } = await setup();
    await lookup(result, [cf, cot]);

    act(() => result.current.handleAddSelected());

    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Failed to Start Mod Download',
        'steam down',
        undefined,
      ),
    );
  });
});
