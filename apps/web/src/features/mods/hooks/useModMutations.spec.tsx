import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerModDto, ServerModsListResponseDto } from '@aegis/api-contracts';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { modsQueryKeys } from '../mods.queries';

import { useModMutations } from './useModMutations';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW_ISO = '2026-11-10T10:00:00.000Z';

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return { ...actual, notifySuccess: vi.fn(), notifyApiError: vi.fn() };
});

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: {
        ...actual.apiClient.mods,
        update: vi.fn(),
        delete: vi.fn(),
        reorder: vi.fn(),
        checkUpdates: vi.fn(),
      },
    },
  };
});

function makeMod(id: string, name: string, loadOrder: number): ServerModDto {
  return {
    id,
    serverId: SERVER_ID,
    sourceType: 'workshop',
    loadTarget: 'client_server',
    workshopId: '1559212036',
    workshopUrl: null,
    folderName: `@${name}`,
    name,
    sizeBytes: 1024,
    remoteUpdatedAt: NOW_ISO,
    remoteCheckedAt: null,
    syncedWorkshopUpdatedAt: NOW_ISO,
    lastSyncedAt: NOW_ISO,
    syncStatus: 'up_to_date',
    enabled: true,
    loadOrder,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };
}

function makeResponse(mods: ServerModDto[], updateAvailableCount = 0): ServerModsListResponseDto {
  return {
    mods,
    launchPreview: { modFlag: '', serverModFlag: '', combinedArgs: [], missingFolderCount: 0 },
    updateAvailableCount,
  };
}

const modA = makeMod('mod-a', 'Alpha', 0);
const modB = makeMod('mod-b', 'Beta', 1);
const modC = makeMod('mod-c', 'Gamma', 2);
const listKey = modsQueryKeys.list(SERVER_ID);

describe('useModMutations', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
    });
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  describe('toggleMutation', () => {
    it('updates enabled, invalidates the list and notifies MOD_ENABLED', async () => {
      vi.mocked(apiClient.mods.update).mockResolvedValue({ ...modA, enabled: true });
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.toggleMutation.mutate({ modId: modA.id, enabled: true }));

      await waitFor(() =>
        expect(notifySuccess).toHaveBeenCalledWith('MOD_ENABLED', { name: 'Alpha' }),
      );
      expect(apiClient.mods.update).toHaveBeenCalledWith(SERVER_ID, modA.id, { enabled: true });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: listKey });
    });

    it('notifies MOD_DISABLED when the mod comes back disabled', async () => {
      vi.mocked(apiClient.mods.update).mockResolvedValue({ ...modA, enabled: false });
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.toggleMutation.mutate({ modId: modA.id, enabled: false }));

      await waitFor(() =>
        expect(notifySuccess).toHaveBeenCalledWith('MOD_DISABLED', { name: 'Alpha' }),
      );
    });

    it('raises an error toast titled "Failed to Toggle Mod" on failure', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.update).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.toggleMutation.mutate({ modId: modA.id, enabled: false }));

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Toggle Mod'),
      );
      expect(notifySuccess).not.toHaveBeenCalled();
    });
  });

  describe('markSyncedMutation', () => {
    it('sends markSynced, invalidates and notifies MOD_MARKED_SYNCED', async () => {
      vi.mocked(apiClient.mods.update).mockResolvedValue(modB);
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.markSyncedMutation.mutate(modB));

      await waitFor(() =>
        expect(notifySuccess).toHaveBeenCalledWith('MOD_MARKED_SYNCED', { name: 'Beta' }),
      );
      expect(apiClient.mods.update).toHaveBeenCalledWith(SERVER_ID, modB.id, { markSynced: true });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: listKey });
    });

    it('raises an error toast titled "Failed to Mark Mod as Synced" on failure', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.update).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.markSyncedMutation.mutate(modB));

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Mark Mod as Synced'),
      );
    });
  });

  describe('deleteMutation', () => {
    it('deletes, calls onDeleted, invalidates and notifies MOD_DELETED', async () => {
      vi.mocked(apiClient.mods.delete).mockResolvedValue({ success: true });
      const onDeleted = vi.fn();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      const { result } = renderHook(() => useModMutations(SERVER_ID, { onDeleted }), { wrapper });

      act(() => result.current.deleteMutation.mutate(modC));

      await waitFor(() =>
        expect(notifySuccess).toHaveBeenCalledWith('MOD_DELETED', { name: 'Gamma' }),
      );
      expect(apiClient.mods.delete).toHaveBeenCalledWith(SERVER_ID, modC.id);
      expect(onDeleted).toHaveBeenCalledTimes(1);
      expect(invalidate).toHaveBeenCalledWith({ queryKey: listKey });
    });

    it('works without an onDeleted option', async () => {
      vi.mocked(apiClient.mods.delete).mockResolvedValue({ success: true });
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.deleteMutation.mutate(modC));

      await waitFor(() =>
        expect(notifySuccess).toHaveBeenCalledWith('MOD_DELETED', { name: 'Gamma' }),
      );
    });

    it('raises an error toast titled "Failed to Remove Mod" and does not call onDeleted on failure', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.delete).mockRejectedValue(error);
      const onDeleted = vi.fn();
      const { result } = renderHook(() => useModMutations(SERVER_ID, { onDeleted }), { wrapper });

      act(() => result.current.deleteMutation.mutate(modC));

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Remove Mod'),
      );
      expect(onDeleted).not.toHaveBeenCalled();
    });
  });

  describe('reorderMutation', () => {
    it('optimistically reorders the cached list with re-indexed load order', async () => {
      queryClient.setQueryData(listKey, makeResponse([modA, modB, modC]));
      let resolveReorder: (value: ServerModsListResponseDto) => void = _value => undefined;
      vi.mocked(apiClient.mods.reorder).mockReturnValue(
        new Promise<ServerModsListResponseDto>(resolve => {
          resolveReorder = resolve;
        }),
      );
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.reorderMutation.mutate(['mod-c', 'mod-a', 'mod-b']));

      await waitFor(() => {
        const cached = queryClient.getQueryData<ServerModsListResponseDto>(listKey);
        expect(cached?.mods.map(m => [m.id, m.loadOrder])).toEqual([
          ['mod-c', 0],
          ['mod-a', 1],
          ['mod-b', 2],
        ]);
      });
      expect(apiClient.mods.reorder).toHaveBeenCalledWith(SERVER_ID, {
        modIds: ['mod-c', 'mod-a', 'mod-b'],
      });

      resolveReorder(makeResponse([modC, modA, modB]));
      await waitFor(() => expect(notifySuccess).toHaveBeenCalledWith('MODS_REORDERED'));
    });

    it('stores the server response in the cache on success', async () => {
      queryClient.setQueryData(listKey, makeResponse([modA, modB]));
      const serverResponse = makeResponse([modB, modA], 3);
      vi.mocked(apiClient.mods.reorder).mockResolvedValue(serverResponse);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.reorderMutation.mutate(['mod-b', 'mod-a']));

      await waitFor(() => expect(notifySuccess).toHaveBeenCalledWith('MODS_REORDERED'));
      expect(queryClient.getQueryData(listKey)).toEqual(serverResponse);
    });

    it('rolls back to the previous cache and raises "Failed to Save Load Order" on failure', async () => {
      const previous = makeResponse([modA, modB, modC]);
      queryClient.setQueryData(listKey, previous);
      const error = new Error('boom');
      vi.mocked(apiClient.mods.reorder).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.reorderMutation.mutate(['mod-c', 'mod-b', 'mod-a']));

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Save Load Order'),
      );
      expect(queryClient.getQueryData(listKey)).toEqual(previous);
      expect(notifySuccess).not.toHaveBeenCalled();
    });

    it('still raises the error toast when there was no cached list to restore', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.reorder).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.reorderMutation.mutate(['mod-a']));

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Save Load Order'),
      );
      expect(queryClient.getQueryData(listKey)).toBeUndefined();
    });
  });

  describe('checkUpdatesMutation', () => {
    it('stores the result in the cache and notifies MOD_UPDATES_CHECKED with the count', async () => {
      const checked = makeResponse([modA, modB], 2);
      vi.mocked(apiClient.mods.checkUpdates).mockResolvedValue(checked);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.checkUpdatesMutation.mutate());

      await waitFor(() =>
        expect(notifySuccess).toHaveBeenCalledWith('MOD_UPDATES_CHECKED', { count: 2 }),
      );
      expect(apiClient.mods.checkUpdates).toHaveBeenCalledWith(SERVER_ID);
      expect(queryClient.getQueryData(listKey)).toEqual(checked);
    });

    it('raises an error toast titled "Update Check Failed" on failure', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.checkUpdates).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.checkUpdatesMutation.mutate());

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Update Check Failed'),
      );
    });
  });
});
