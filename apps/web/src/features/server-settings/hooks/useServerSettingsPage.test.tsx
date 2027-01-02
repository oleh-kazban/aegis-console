import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  EMPTY_LAUNCH_OPTIONS,
  type ServerDetailDto,
  type ServerSummaryDto,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { serverQueryKeys } from '@aegis/web/core';

import { useServerSettingsPage } from './useServerSettingsPage';

const mockNavigate = vi.fn();
const mockSetActiveServerId = vi.fn();

const activeSummary: ServerSummaryDto = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'DayZ Namalsk',
  description: null,
  status: 'stopped',
  gamePort: 2402,
  queryPort: 27018,
  rconPort: 2410,
  isDefault: false,
  lastExit: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const otherSummary: ServerSummaryDto = {
  ...activeSummary,
  id: '11111111-1111-4111-8111-111111111111',
  name: 'DayZ Chernarus',
  isDefault: true,
};

const serverDetail: ServerDetailDto = {
  ...activeSummary,
  installPath: 'C:\\DayZServer',
  profilePath: 'profiles',
  missionPath: 'mpmissions\\a',
  launchOptions: EMPTY_LAUNCH_OPTIONS,
  runtime: null,
  pendingStop: null,
  restartRequested: false,
  hostTimeZone: 'UTC',
  autoRestart: false,
  startWithAegis: false,
  maxPlayers: 60,
  rconIp: '127.0.0.1',
  publicAddress: null,
  playerMessageLanguage: 'en-US',
  playerWarningMinutes: [30, 20, 15, 10, 5, 4, 3, 2],
  rconPassword: null,
};

let mockServers: ServerSummaryDto[] = [];
let currentActive: ServerSummaryDto | null = null;

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => ({
      servers: mockServers,
      activeServer: currentActive,
      activeServerId: currentActive?.id ?? null,
      setActiveServerId: mockSetActiveServerId,
      isLoading: false,
      error: null,
    }),
  };
});

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: {
        ...actual.apiClient.servers,
        get: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    },
  };
});

function conflictError(message: string): ApiError {
  return new ApiError('Conflict', 409, {
    statusCode: 409,
    error: 'Conflict',
    errorCode: 'SERVER_RUNNING_DELETE_LOCKED',
    message,
    params: { id: activeSummary.id, name: 'DayZ Namalsk', status: 'running' },
  });
}

function plainError(): ApiError {
  return new ApiError('Boom', 500, {
    statusCode: 500,
    error: 'Internal Server Error',
    errorCode: 'INTERNAL_ERROR',
    message: 'Boom',
  });
}

describe('useServerSettingsPage', () => {
  let queryClient: QueryClient;

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('s');
    vi.spyOn(showToast, 'error').mockReturnValue('e');
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    });
    mockServers = [otherSummary, activeSummary];
    currentActive = { ...activeSummary };
    vi.mocked(apiClient.servers.get).mockResolvedValue({ ...serverDetail });
    vi.mocked(apiClient.servers.update).mockResolvedValue({ ...serverDetail });
    vi.mocked(apiClient.servers.delete).mockResolvedValue({ success: true });
  });

  async function loaded() {
    const view = renderHook(() => useServerSettingsPage(), { wrapper });
    await waitFor(() => expect(view.result.current.detail).toBeDefined());
    return view;
  }

  it('exposes the servers and the active server, and loads the detail', async () => {
    const { result } = renderHook(() => useServerSettingsPage(), { wrapper });
    expect(result.current.isLoading).toBe(true);

    await waitFor(() => expect(result.current.detail).toBeDefined());

    expect(result.current.isLoading).toBe(false);
    expect(result.current.servers).toEqual(mockServers);
    expect(result.current.activeServer?.id).toBe(activeSummary.id);
    expect(result.current.detail?.name).toBe('DayZ Namalsk');
    expect(apiClient.servers.get).toHaveBeenCalledWith(activeSummary.id);
    expect(result.current.isServerLocked).toBe(false);
    expect(result.current.isDeleteDisabled).toBe(false);
  });

  it('disables delete while the detail is not loaded', () => {
    const { result } = renderHook(() => useServerSettingsPage(), { wrapper });
    expect(result.current.isDeleteDisabled).toBe(true);
  });

  it('locks the server and disables delete for an active status', async () => {
    vi.mocked(apiClient.servers.get).mockResolvedValue({ ...serverDetail, status: 'running' });
    const { result } = renderHook(() => useServerSettingsPage(), { wrapper });

    await waitFor(() => expect(result.current.detail).toBeDefined());

    expect(result.current.isServerLocked).toBe(true);
    expect(result.current.isDeleteDisabled).toBe(true);
  });

  it('does not query the detail without an active server', () => {
    currentActive = null;
    renderHook(() => useServerSettingsPage(), { wrapper });
    expect(apiClient.servers.get).not.toHaveBeenCalled();
  });

  it('reports a detail error without an error toast', async () => {
    vi.mocked(apiClient.servers.get).mockRejectedValue(conflictError('gone'));
    const { result } = renderHook(() => useServerSettingsPage(), { wrapper });

    await waitFor(() => expect(result.current.detailError).toBeTruthy());

    expect(result.current.detail).toBeUndefined();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  describe('handleSave', () => {
    it('updates the server, caches the detail, toasts SERVER_UPDATED and calls onSaved', async () => {
      const saved = { ...serverDetail, name: 'Renamed' };
      vi.mocked(apiClient.servers.update).mockResolvedValue(saved);
      vi.mocked(apiClient.servers.get).mockResolvedValue(saved);
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      const { result } = await loaded();
      const onSaved = vi.fn();

      act(() => {
        result.current.handleSave(
          { description: 'x', isDefault: false },
          {
            onSaved,
            onError: () => false,
          },
        );
      });

      await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
      expect(apiClient.servers.update).toHaveBeenCalledWith(activeSummary.id, {
        description: 'x',
        isDefault: false,
      });
      expect(queryClient.getQueryData(serverQueryKeys.detail(activeSummary.id))).toEqual(saved);
      expect(invalidate).toHaveBeenCalled();
      expect(showToast.success).toHaveBeenCalledTimes(1);
      expect(showToast.error).not.toHaveBeenCalled();
    });

    it('does not toast an error when the form reports the error inline', async () => {
      vi.mocked(apiClient.servers.update).mockRejectedValue(conflictError('bad'));
      const { result } = await loaded();
      const onError = vi.fn().mockReturnValue(true);

      act(() => {
        result.current.handleSave(
          { description: 'x', isDefault: false },
          {
            onSaved: vi.fn(),
            onError,
          },
        );
      });

      await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(showToast.error).not.toHaveBeenCalled();
    });

    it('toasts Update Failed when the form does not show the error', async () => {
      vi.mocked(apiClient.servers.update).mockRejectedValue(plainError());
      const { result } = await loaded();

      act(() => {
        result.current.handleSave(
          { description: 'x', isDefault: false },
          {
            onSaved: vi.fn(),
            onError: () => false,
          },
        );
      });

      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      expect(showToast.error).toHaveBeenCalledWith('Update Failed', expect.anything(), undefined);
    });

    it('ignores a second save while one is in flight', async () => {
      let resolve: (value: ServerDetailDto) => void = _value => undefined;
      vi.mocked(apiClient.servers.update).mockImplementation(
        () =>
          new Promise<ServerDetailDto>(r => {
            resolve = r;
          }),
      );
      const { result } = await loaded();
      const callbacks = { onSaved: vi.fn(), onError: () => false };

      act(() => {
        result.current.handleSave({ description: 'a', isDefault: false }, callbacks);
        result.current.handleSave({ description: 'b', isDefault: false }, callbacks);
      });

      await waitFor(() => expect(apiClient.servers.update).toHaveBeenCalledTimes(1));
      expect(result.current.updateMutationPending).toBe(true);
      await act(async () => {
        resolve({ ...serverDetail });
      });
      await waitFor(() => expect(result.current.updateMutationPending).toBe(false));
    });
  });

  describe('handleConfirmDelete', () => {
    it('deletes, toasts SERVER_DELETED, calls onDone and switches to the next server', async () => {
      const { result } = await loaded();
      const onDone = vi.fn();

      act(() => {
        result.current.handleConfirmDelete(onDone);
      });

      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
      expect(apiClient.servers.delete).toHaveBeenCalledWith(activeSummary.id);
      expect(showToast.success).toHaveBeenCalledTimes(1);
      expect(mockSetActiveServerId).toHaveBeenCalledWith(otherSummary.id, {
        ignoreBlocker: true,
      });
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('removes the deleted server from the list cache', async () => {
      queryClient.setDefaultOptions({
        queries: { retry: false, gcTime: Infinity },
        mutations: { retry: false },
      });
      queryClient.setQueryData(serverQueryKeys.list(), [otherSummary, activeSummary]);
      const { result } = await loaded();

      act(() => {
        result.current.handleConfirmDelete();
      });

      await waitFor(() => expect(mockSetActiveServerId).toHaveBeenCalled());
      expect(queryClient.getQueryData(serverQueryKeys.list())).toEqual([otherSummary]);
    });

    it('navigates to the dashboard without a serverId when no server is left', async () => {
      mockServers = [activeSummary];
      const { result } = await loaded();

      act(() => {
        result.current.handleConfirmDelete();
      });

      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      expect(mockSetActiveServerId).not.toHaveBeenCalled();
      const arg = mockNavigate.mock.calls[0][0] as {
        to: string;
        ignoreBlocker: boolean;
        search: (prev: Record<string, unknown>) => Record<string, unknown>;
      };
      expect(arg.to).toBe('/dashboard');
      expect(arg.ignoreBlocker).toBe(true);
      expect(arg.search({ serverId: activeSummary.id, tab: 'x' })).toEqual({ tab: 'x' });
    });

    it('toasts Delete Failed, keeps the server and does not call onDone on failure', async () => {
      vi.mocked(apiClient.servers.delete).mockRejectedValue(conflictError('locked'));
      const { result } = await loaded();
      const onDone = vi.fn();

      act(() => {
        result.current.handleConfirmDelete(onDone);
      });

      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      expect(onDone).not.toHaveBeenCalled();
      expect(mockSetActiveServerId).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('ignores a second delete while one is in flight', async () => {
      let resolve: (value: { success: boolean }) => void = _value => undefined;
      vi.mocked(apiClient.servers.delete).mockImplementation(
        () =>
          new Promise<{ success: boolean }>(r => {
            resolve = r;
          }),
      );
      const { result } = await loaded();

      act(() => {
        result.current.handleConfirmDelete();
        result.current.handleConfirmDelete();
      });

      await waitFor(() => expect(apiClient.servers.delete).toHaveBeenCalledTimes(1));
      expect(result.current.isDeleting).toBe(true);
      await act(async () => {
        resolve({ success: true });
      });
      await waitFor(() => expect(mockSetActiveServerId).toHaveBeenCalled());
    });
  });
});
