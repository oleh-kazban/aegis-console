import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerModDto, ServerModsListResponseDto } from '@aegis/api-contracts';

import { useModsList } from './useModsList';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW_ISO = '2026-11-10T10:00:00.000Z';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: { ...actual.apiClient.mods, list: vi.fn() },
    },
  };
});

function makeMod(overrides: Partial<ServerModDto>): ServerModDto {
  return {
    id: '22222222-2222-4222-8222-222222222221',
    serverId: SERVER_ID,
    sourceType: 'workshop',
    loadTarget: 'client_server',
    workshopId: '1559212036',
    workshopUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=1559212036',
    folderName: '@CF',
    name: 'CF',
    sizeBytes: 1024,
    remoteUpdatedAt: NOW_ISO,
    remoteCheckedAt: null,
    syncedWorkshopUpdatedAt: NOW_ISO,
    lastSyncedAt: NOW_ISO,
    syncStatus: 'up_to_date',
    enabled: true,
    loadOrder: 0,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeResponse(mods: ServerModDto[]): ServerModsListResponseDto {
  return {
    mods,
    launchPreview: { modFlag: '', serverModFlag: '', combinedArgs: [], missingFolderCount: 0 },
    updateAvailableCount: 0,
  };
}

describe('useModsList', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it('returns the mods, workshop ids and hasWorkshopMods once the list loads', async () => {
    const local = makeMod({
      id: 'local-1',
      sourceType: 'local',
      workshopId: null,
      workshopUrl: null,
      loadOrder: 1,
    });
    const workshop = makeMod({});
    const response = makeResponse([workshop, local]);
    vi.mocked(apiClient.mods.list).mockResolvedValue(response);

    const { result } = renderHook(() => useModsList(SERVER_ID), { wrapper });
    expect(result.current.isLoading).toBe(true);

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(apiClient.mods.list).toHaveBeenCalledWith(SERVER_ID);
    expect(result.current.modsResponse).toEqual(response);
    expect(result.current.mods).toEqual([workshop, local]);
    expect(result.current.installedWorkshopIds).toEqual(new Set(['1559212036']));
    expect(result.current.hasWorkshopMods).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('reports no workshop mods when only local mods exist', async () => {
    const local = makeMod({ sourceType: 'local', workshopId: null, workshopUrl: null });
    vi.mocked(apiClient.mods.list).mockResolvedValue(makeResponse([local]));

    const { result } = renderHook(() => useModsList(SERVER_ID), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.hasWorkshopMods).toBe(false);
    expect(result.current.installedWorkshopIds.size).toBe(0);
  });

  it('does not count a workshop mod without a workshop id as a workshop mod', async () => {
    const odd = makeMod({ sourceType: 'workshop', workshopId: null });
    vi.mocked(apiClient.mods.list).mockResolvedValue(makeResponse([odd]));

    const { result } = renderHook(() => useModsList(SERVER_ID), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.hasWorkshopMods).toBe(false);
  });

  it('collects the workshop id of every mod regardless of source type', async () => {
    const a = makeMod({ id: 'a', workshopId: '111' });
    const b = makeMod({ id: 'b', sourceType: 'local', workshopId: '222', loadOrder: 1 });
    const c = makeMod({ id: 'c', sourceType: 'local', workshopId: null, loadOrder: 2 });
    vi.mocked(apiClient.mods.list).mockResolvedValue(makeResponse([a, b, c]));

    const { result } = renderHook(() => useModsList(SERVER_ID), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.installedWorkshopIds).toEqual(new Set(['111', '222']));
  });

  it('does not fetch and returns empty defaults when the server id is empty', () => {
    const { result } = renderHook(() => useModsList(''), { wrapper });

    expect(apiClient.mods.list).not.toHaveBeenCalled();
    expect(result.current.modsResponse).toBeUndefined();
    expect(result.current.mods).toEqual([]);
    expect(result.current.installedWorkshopIds.size).toBe(0);
    expect(result.current.hasWorkshopMods).toBe(false);
  });

  it('exposes the error when the list request fails', async () => {
    vi.mocked(apiClient.mods.list).mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useModsList(SERVER_ID), { wrapper });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.error?.message).toBe('Network error');
    expect(result.current.mods).toEqual([]);
  });
});
