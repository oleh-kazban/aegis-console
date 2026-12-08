import type { ReactNode, SyntheticEvent } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { SteamSettingsDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { useSteamSettingsForm } from './useSteamSettingsForm';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      steam: { updateSettings: vi.fn() },
    },
  };
});

const settings: SteamSettingsDto = {
  id: 'default',
  steamCmdPath: 'C:\\steamcmd\\steamcmd.exe',
  steamWorkshopPath: 'C:\\ws',
  steamMetaPath: 'C:\\meta',
  authMode: 'anonymous',
  steamUsername: null,
  hasPassword: false,
  gameServerAppId: 223350,
  workshopAppId: 221100,
  branch: 'public',
  hasBranchPassword: false,
  hasSteamWebApiKey: false,
  sessionStatus: 'UNAUTHENTICATED',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const fakeEvent = { preventDefault: vi.fn() } as unknown as SyntheticEvent;

describe('useSteamSettingsForm', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('toast-ok');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-err');
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    vi.mocked(apiClient.steam.updateSettings).mockImplementation(async dto => ({
      ...settings,
      ...dto,
      steamUsername: dto.steamUsername ?? null,
    }));
  });

  const setup = (s: SteamSettingsDto = settings) =>
    renderHook(() => useSteamSettingsForm(s), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });

  it('starts from the settings with no changes and no transient flags', () => {
    const { result } = setup();
    expect(result.current.values.steamCmdPath).toBe(settings.steamCmdPath);
    expect(result.current.hasChanges).toBe(false);
    expect(result.current.isSaving).toBe(false);
    expect(result.current.isUpdatingApiKey).toBe(false);
    expect(result.current.fieldErrors).toEqual({});
  });

  it('flags changes after setField and clears them when set back', () => {
    const { result } = setup();
    act(() => result.current.setField('steamCmdPath', 'C:\\other'));
    expect(result.current.values.steamCmdPath).toBe('C:\\other');
    expect(result.current.hasChanges).toBe(true);
    act(() => result.current.setField('steamCmdPath', 'C:\\steamcmd\\steamcmd.exe'));
    expect(result.current.hasChanges).toBe(false);
  });

  it('unchecking the custom branch resets the branch and clears the branch password state', () => {
    const { result } = setup({ ...settings, branch: 'exp', hasBranchPassword: true });
    expect(result.current.values.useCustomBranch).toBe(true);
    act(() => result.current.startBranchPasswordChange());
    act(() => result.current.setField('branchPassword', 'pw'));
    act(() => result.current.toggleCustomBranch(false));
    expect(result.current.values.useCustomBranch).toBe(false);
    expect(result.current.values.branch).toBe('public');
    expect(result.current.values.branchPassword).toBe('');
    expect(result.current.values.isChangingBranchPassword).toBe(false);
  });

  it('checking the custom branch enables it', () => {
    const { result } = setup();
    act(() => result.current.toggleCustomBranch(true));
    expect(result.current.values.useCustomBranch).toBe(true);
  });

  it('starts and cancels a password change, clearing the typed password', () => {
    const { result } = setup();
    act(() => result.current.startPasswordChange());
    expect(result.current.values.isChangingPassword).toBe(true);
    act(() => result.current.setField('steamPassword', 'secret'));
    act(() => result.current.cancelPasswordChange());
    expect(result.current.values.isChangingPassword).toBe(false);
    expect(result.current.values.steamPassword).toBe('');
  });

  it('starts and cancels a branch password change, clearing the typed password', () => {
    const { result } = setup();
    act(() => result.current.startBranchPasswordChange());
    expect(result.current.values.isChangingBranchPassword).toBe(true);
    act(() => result.current.setField('branchPassword', 'secret'));
    act(() => result.current.cancelBranchPasswordChange());
    expect(result.current.values.isChangingBranchPassword).toBe(false);
    expect(result.current.values.branchPassword).toBe('');
  });

  it('starts and cancels an api key update, clearing the typed key', () => {
    const { result } = setup();
    act(() => result.current.startApiKeyUpdate());
    expect(result.current.isUpdatingApiKey).toBe(true);
    act(() => result.current.setField('steamWebApiKey', 'KEY'));
    act(() => result.current.cancelApiKeyUpdate());
    expect(result.current.isUpdatingApiKey).toBe(false);
    expect(result.current.values.steamWebApiKey).toBe('');
  });

  it('marks the key for clearing (dropping typed text) and undoes it', () => {
    const { result } = setup();
    act(() => result.current.setField('steamWebApiKey', 'KEY'));
    act(() => result.current.markClearApiKey());
    expect(result.current.values.clearApiKeyOnSave).toBe(true);
    expect(result.current.values.steamWebApiKey).toBe('');
    act(() => result.current.undoClearApiKey());
    expect(result.current.values.clearApiKeyOnSave).toBe(false);
  });

  it('does not send a request when nothing changed', () => {
    const { result } = setup();
    act(() => result.current.handleSubmit(fakeEvent));
    expect(apiClient.steam.updateSettings).not.toHaveBeenCalled();
  });

  it('saves, updates the cache, toasts and resets the transient state', async () => {
    const { result } = setup();
    act(() => result.current.startApiKeyUpdate());
    act(() => result.current.setField('steamWebApiKey', 'KEY'));
    act(() => result.current.setField('steamCmdPath', 'C:\\other'));
    act(() => result.current.handleSubmit(fakeEvent));

    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
    expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ steamCmdPath: 'C:\\other', steamWebApiKey: 'KEY' }),
    );
    expect(queryClient.getQueryData(['steam-settings'])).toEqual(
      expect.objectContaining({ steamCmdPath: 'C:\\other' }),
    );
    await waitFor(() => expect(result.current.isUpdatingApiKey).toBe(false));
    expect(result.current.values.steamWebApiKey).toBe('');
    expect(result.current.values.steamPassword).toBe('');
    expect(result.current.values.branchPassword).toBe('');
  });

  it('saves another setting with all paths unset, sends no path and toasts green (AC-5)', async () => {
    const unset = { ...settings, steamCmdPath: null, steamWorkshopPath: null, steamMetaPath: null };
    const { result } = setup(unset);
    act(() => result.current.setField('workshopAppId', 221101));
    act(() => result.current.handleSubmit(fakeEvent));

    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
    const dto = vi.mocked(apiClient.steam.updateSettings).mock.calls[0]?.[0];
    expect(dto).toMatchObject({ workshopAppId: 221101 });
    expect(dto).not.toHaveProperty('steamCmdPath');
    expect(dto).not.toHaveProperty('steamWorkshopPath');
    expect(dto).not.toHaveProperty('steamMetaPath');
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('sends a path typed into an unset field and toasts green (AC-6)', async () => {
    const { result } = setup({ ...settings, steamCmdPath: null });
    act(() => result.current.setField('steamCmdPath', ' D:\\steamcmd\\steamcmd.exe '));
    act(() => result.current.handleSubmit(fakeEvent));

    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
    expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ steamCmdPath: 'D:\\steamcmd\\steamcmd.exe' }),
    );
  });

  it('sends null when the admin empties a set path (AC-7)', async () => {
    const { result } = setup();
    act(() => result.current.setField('steamWorkshopPath', '  '));
    act(() => result.current.handleSubmit(fakeEvent));

    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
    const dto = vi.mocked(apiClient.steam.updateSettings).mock.calls[0]?.[0];
    expect(dto).toMatchObject({ steamWorkshopPath: null });
    expect(dto).not.toHaveProperty('steamCmdPath');
  });

  it('ignores a second submit while the first is in flight', async () => {
    let resolve: (v: SteamSettingsDto) => void = _v => undefined;
    vi.mocked(apiClient.steam.updateSettings).mockReturnValue(
      new Promise<SteamSettingsDto>(r => {
        resolve = r;
      }),
    );
    const { result } = setup();
    act(() => result.current.setField('steamCmdPath', 'C:\\other'));
    act(() => result.current.handleSubmit(fakeEvent));
    act(() => result.current.handleSubmit(fakeEvent));
    await waitFor(() => expect(apiClient.steam.updateSettings).toHaveBeenCalledTimes(1));
    await act(async () => resolve({ ...settings, steamCmdPath: 'C:\\other' }));
  });

  it('blocks the save and shows required-field errors in account mode', () => {
    const { result } = setup();
    act(() => result.current.setField('authMode', 'account'));
    act(() => result.current.handleSubmit(fakeEvent));
    expect(apiClient.steam.updateSettings).not.toHaveBeenCalled();
    expect(result.current.fieldErrors).toEqual({
      steamUsername: 'Steam username is required for dedicated account mode',
      steamPassword: 'Password is required when configuring a dedicated Steam account',
    });
  });

  it('shows a 400 with fieldErrors inline and raises no error toast', async () => {
    const message = 'SteamCMD path does not exist';
    vi.mocked(apiClient.steam.updateSettings).mockRejectedValueOnce(
      new ApiError(message, 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'INVALID_STEAMCMD_PATH',
        message,
        fieldErrors: { steamCmdPath: { code: 'INVALID_STEAMCMD_PATH', message } },
      }),
    );
    const { result } = setup();
    act(() => result.current.setField('steamCmdPath', 'C:\\missing'));
    act(() => result.current.handleSubmit(fakeEvent));

    await waitFor(() => expect(result.current.fieldErrors.steamCmdPath).toBe(message));
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('raises the red toast for a 500', async () => {
    vi.mocked(apiClient.steam.updateSettings).mockRejectedValueOnce(
      new ApiError('Boom', 500, {
        statusCode: 500,
        error: 'Internal Server Error',
        errorCode: 'INTERNAL_ERROR',
        message: 'Boom',
      }),
    );
    const { result } = setup();
    act(() => result.current.setField('steamCmdPath', 'C:\\other'));
    act(() => result.current.handleSubmit(fakeEvent));

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
    expect(showToast.error).toHaveBeenCalledWith(
      'Failed to Save Steam Settings',
      expect.any(String),
      undefined,
    );
  });
});
