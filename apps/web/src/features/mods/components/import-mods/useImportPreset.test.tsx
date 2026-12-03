import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { ModPresetDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { useImportPreset } from './useImportPreset';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: { ...actual.apiClient.mods, importPreset: vi.fn() },
    },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const preset: ModPresetDto = {
  steamWsMods: [{ workshopId: '1559212036', name: 'CF' }],
  steamWsServerMods: [],
};
const response = {
  added: [],
  skippedCount: 0,
  removedCount: 0,
  mods: [],
  launchPreview: { modFlag: '', serverModFlag: '', combinedArgs: [], missingFolderCount: 0 },
  updateAvailableCount: 0,
};

describe('useImportPreset', () => {
  let queryClient: QueryClient;
  const onImported = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('toast-ok');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-err');
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  });

  const setup = () =>
    renderHook(() => useImportPreset({ serverId: SERVER_ID, onImported }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });

  it('sends the preset and mode for the server', async () => {
    vi.mocked(apiClient.mods.importPreset).mockResolvedValue(response);
    const { result } = setup();

    act(() => result.current.importPreset({ preset, mode: 'replace' }));

    await waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(apiClient.mods.importPreset).toHaveBeenCalledWith(SERVER_ID, {
      preset,
      mode: 'replace',
    });
  });

  it('on success invalidates mods, shows the success toast, then calls onImported', async () => {
    vi.mocked(apiClient.mods.importPreset).mockResolvedValue(response);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = setup();

    act(() => result.current.importPreset({ preset, mode: 'merge' }));

    await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
    expect(invalidate).toHaveBeenCalled();
    expect(showToast.success).toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
    expect(invalidate.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(showToast.success).mock.invocationCallOrder[0],
    );
    expect(vi.mocked(showToast.success).mock.invocationCallOrder[0]).toBeLessThan(
      onImported.mock.invocationCallOrder[0],
    );
  });

  it('reports pending while the request runs', async () => {
    let resolve: (value: typeof response) => void = _value => undefined;
    vi.mocked(apiClient.mods.importPreset).mockReturnValue(
      new Promise<typeof response>(r => (resolve = r)),
    );
    const { result } = setup();
    expect(result.current.isPending).toBe(false);

    act(() => result.current.importPreset({ preset, mode: 'merge' }));
    await waitFor(() => expect(result.current.isPending).toBe(true));

    await act(async () => resolve(response));
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it('shows a 400 with field errors inline and raises no error toast', async () => {
    vi.mocked(apiClient.mods.importPreset).mockRejectedValueOnce(
      new ApiError('Validation failed', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'VALIDATION_FAILED',
        message: 'Mod name is required',
        fieldErrors: {
          'preset.steamWsMods.0.name': {
            code: 'VALIDATION_FAILED',
            message: 'Mod name is required',
          },
        },
      }),
    );
    const { result } = setup();

    act(() => result.current.importPreset({ preset, mode: 'merge' }));

    await waitFor(() =>
      expect(result.current.apiFieldErrors).toEqual({
        'preset.steamWsMods.0.name': 'Mod name is required',
      }),
    );
    expect(showToast.error).not.toHaveBeenCalled();
    expect(onImported).not.toHaveBeenCalled();
  });

  it('raises the red toast for a 500 and leaves no field errors', async () => {
    vi.mocked(apiClient.mods.importPreset).mockRejectedValueOnce(
      new ApiError('Server error', 500, {
        statusCode: 500,
        error: 'Internal Server Error',
        errorCode: 'INTERNAL_ERROR',
        message: 'Boom',
      }),
    );
    const { result } = setup();

    act(() => result.current.importPreset({ preset, mode: 'merge' }));

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.apiFieldErrors).toEqual({});
    expect(onImported).not.toHaveBeenCalled();
  });

  it('raises the red toast for a 400 without field errors', async () => {
    vi.mocked(apiClient.mods.importPreset).mockRejectedValueOnce(
      new ApiError('Bad request', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'VALIDATION_FAILED',
        message: 'Bad preset',
      }),
    );
    const { result } = setup();

    act(() => result.current.importPreset({ preset, mode: 'merge' }));

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.apiFieldErrors).toEqual({});
  });

  it('raises the red toast for a network error', async () => {
    vi.mocked(apiClient.mods.importPreset).mockRejectedValueOnce(new Error('Network down'));
    const { result } = setup();

    act(() => result.current.importPreset({ preset, mode: 'merge' }));

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
    expect(result.current.apiFieldErrors).toEqual({});
  });

  it('clearApiFieldErrors empties the field errors', async () => {
    vi.mocked(apiClient.mods.importPreset).mockRejectedValueOnce(
      new ApiError('Validation failed', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'VALIDATION_FAILED',
        message: 'Mod name is required',
        fieldErrors: {
          'preset.steamWsMods.0.name': {
            code: 'VALIDATION_FAILED',
            message: 'Mod name is required',
          },
        },
      }),
    );
    const { result } = setup();
    act(() => result.current.importPreset({ preset, mode: 'merge' }));
    await waitFor(() => expect(Object.keys(result.current.apiFieldErrors)).toHaveLength(1));

    act(() => result.current.clearApiFieldErrors());

    expect(result.current.apiFieldErrors).toEqual({});
  });
});
