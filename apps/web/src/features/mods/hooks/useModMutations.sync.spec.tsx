import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { BackgroundTaskDto, ServerModDto } from '@aegis/api-contracts';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../../core/realtime/task-progress.realtime';

import { useModMutations } from './useModMutations';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW_ISO = '2026-11-10T10:00:00.000Z';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
);
vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: toast,
}));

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
        delete: vi.fn(),
        download: vi.fn(),
        downloadBatch: vi.fn(),
        verify: vi.fn(),
      },
    },
  };
});

const mod: ServerModDto = {
  id: '22222222-2222-4222-8222-222222222222',
  serverId: SERVER_ID,
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: '1559212036',
  workshopUrl: null,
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
};

const accepted: { task: BackgroundTaskDto } = {
  task: {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'mod_download',
    serverId: SERVER_ID,
    label: 'Downloading CF',
    state: 'running',
    progress: { percent: null, phase: 'queued' },
    message: null,
    errorCode: null,
    startedAt: NOW_ISO,
    finishedAt: null,
  },
};

describe('useModMutations SteamCMD actions', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  describe('deleteMutation with cache', () => {
    it('asks the server to delete the cached files too when deleteCache is set', async () => {
      vi.mocked(apiClient.mods.delete).mockResolvedValue({ success: true });
      const onDeleted = vi.fn();
      const { result } = renderHook(() => useModMutations(SERVER_ID, { onDeleted }), { wrapper });

      act(() => result.current.deleteMutation.mutate({ mod, deleteCache: true }));

      await waitFor(() =>
        expect(notifySuccess).toHaveBeenCalledWith('MOD_DELETED', { name: 'CF' }),
      );
      expect(apiClient.mods.delete).toHaveBeenCalledWith(SERVER_ID, mod.id, { deleteCache: true });
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });

    it('keeps the cache when the wrapped input does not ask to delete it', async () => {
      vi.mocked(apiClient.mods.delete).mockResolvedValue({ success: true });
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.deleteMutation.mutate({ mod, deleteCache: false }));

      await waitFor(() => expect(notifySuccess).toHaveBeenCalled());
      expect(apiClient.mods.delete).toHaveBeenCalledWith(SERVER_ID, mod.id);
    });
  });

  describe('downloadMutation', () => {
    it('starts the download, refreshes tasks and toasts the mod name', async () => {
      vi.mocked(apiClient.mods.download).mockResolvedValue(accepted);
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.downloadMutation.mutate(mod));

      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(apiClient.mods.download).toHaveBeenCalledWith(SERVER_ID, mod.id);
      expect(invalidate).toHaveBeenCalledWith({ queryKey: TASKS_QUERY_KEY });
      expect(toast.success).toHaveBeenCalledWith(
        'Mod Download Started',
        'SteamCMD is downloading and linking "CF" in the background.',
      );
    });

    it('raises an error toast on failure', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.download).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.downloadMutation.mutate(mod));

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Start Mod Download'),
      );
      expect(toast.success).not.toHaveBeenCalled();
    });
  });

  describe('downloadBatchMutation', () => {
    it('starts a missing-and-outdated batch, refreshes tasks and toasts', async () => {
      vi.mocked(apiClient.mods.downloadBatch).mockResolvedValue(accepted);
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.downloadBatchMutation.mutate());

      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(apiClient.mods.downloadBatch).toHaveBeenCalledWith(SERVER_ID, {
        scope: 'missing_and_outdated',
      });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: TASKS_QUERY_KEY });
      expect(toast.success).toHaveBeenCalledWith(
        'Batch Mod Download Started',
        'SteamCMD is downloading missing and outdated mods in a single session.',
      );
    });

    it('raises an error toast on failure', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.downloadBatch).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.downloadBatchMutation.mutate());

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Start Mod Download'),
      );
    });
  });

  describe('verifyMutation', () => {
    it('verifies a single mod by id and names it in the toast', async () => {
      vi.mocked(apiClient.mods.verify).mockResolvedValue(accepted);
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.verifyMutation.mutate(mod));

      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(apiClient.mods.verify).toHaveBeenCalledWith(SERVER_ID, { modId: mod.id });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: TASKS_QUERY_KEY });
      expect(toast.success).toHaveBeenCalledWith(
        'Mod Verification Started',
        'Validating files, link, and .bikey keys for "CF".',
      );
    });

    it('verifies every mod when no mod is given', async () => {
      vi.mocked(apiClient.mods.verify).mockResolvedValue(accepted);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.verifyMutation.mutate(undefined));

      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(apiClient.mods.verify).toHaveBeenCalledWith(SERVER_ID, {});
      expect(toast.success).toHaveBeenCalledWith(
        'Mod Verification Started',
        'Validating files, links, and .bikey keys for all enabled Workshop mods.',
      );
    });

    it('raises an error toast on failure', async () => {
      const error = new Error('boom');
      vi.mocked(apiClient.mods.verify).mockRejectedValue(error);
      const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

      act(() => result.current.verifyMutation.mutate(mod));

      await waitFor(() =>
        expect(notifyApiError).toHaveBeenCalledWith(error, 'Failed to Start Mod Verification'),
      );
    });
  });
});
