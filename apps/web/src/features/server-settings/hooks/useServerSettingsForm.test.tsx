import type { ReactNode, SyntheticEvent } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  EMPTY_LAUNCH_OPTIONS,
  type ServerDetailDto,
  type ValidateServerPathsResponseDto,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { buildUpdateServerPayload, toServerSettingsValues } from '../server-settings.utils';

import { useServerSettingsForm } from './useServerSettingsForm';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: { ...actual.apiClient.servers, validatePaths: vi.fn() },
    },
  };
});

const detail: ServerDetailDto = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'DayZ Namalsk',
  description: 'Namalsk survival server',
  status: 'stopped',
  gamePort: 2402,
  queryPort: 27018,
  rconPort: 2410,
  isDefault: false,
  lastExit: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  installPath: 'C:\\DayZServer\\Namalsk',
  profilePath: 'profiles',
  missionPath: 'mpmissions\\dayzOffline.namalsk',
  launchOptions: { ...EMPTY_LAUNCH_OPTIONS, cpuCount: 4, doLogs: true },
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
  rconPassword: 'current-rcon-secret',
};

const pathsResult = {
  serverId: detail.id,
  valid: true,
  platform: 'win32',
  checkedAt: new Date().toISOString(),
  writesProbeFile: true,
} as unknown as ValidateServerPathsResponseDto;

const submitEvent = { preventDefault: vi.fn() } as unknown as SyntheticEvent;

function fieldErrorsApiError(field: string): ApiError {
  return new ApiError('Validation failed', 400, {
    statusCode: 400,
    error: 'Bad Request',
    errorCode: 'VALIDATION_FAILED',
    message: 'Invalid',
    fieldErrors: { [field]: { code: 'INVALID_VALUE', message: 'Bad value' } },
  });
}

function setup(initial: ServerDetailDto = detail) {
  const onSave = vi.fn();
  const onHasChangesChange = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    (props: { detail: ServerDetailDto }) =>
      useServerSettingsForm({
        detail: props.detail,
        onSave,
        isSaving: false,
        onHasChangesChange,
      }),
    { wrapper, initialProps: { detail: initial } },
  );
  return { ...view, onSave, onHasChangesChange };
}

describe('useServerSettingsForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('s');
    vi.spyOn(showToast, 'error').mockReturnValue('e');
  });

  it('starts from the detail values with no changes', () => {
    const { result } = setup();
    expect(result.current.values).toEqual(toServerSettingsValues(detail));
    expect(result.current.hasChanges).toBe(false);
    expect(result.current.isServerLocked).toBe(false);
    expect(result.current.validationResult).toBeNull();
    expect(result.current.isValidating).toBe(false);
  });

  it('reports a locked server for an active status', () => {
    const { result } = setup({ ...detail, status: 'running' });
    expect(result.current.isServerLocked).toBe(true);
  });

  it('setField updates a value and reports changes through onHasChangesChange', async () => {
    const { result, onHasChangesChange } = setup();
    await waitFor(() => expect(onHasChangesChange).toHaveBeenLastCalledWith(false));

    act(() => {
      result.current.setField('description', 'Edited');
    });

    expect(result.current.values.description).toBe('Edited');
    expect(result.current.hasChanges).toBe(true);
    await waitFor(() => expect(onHasChangesChange).toHaveBeenLastCalledWith(true));
  });

  it('takes a refetched RCON password from the detail', () => {
    const { result, rerender } = setup();
    rerender({ detail: { ...detail, rconPassword: 'rotated-secret' } });
    expect(result.current.values.rconPassword).toBe('rotated-secret');
  });

  it('takes a refetched mission path from the detail', () => {
    const { result, rerender } = setup();
    rerender({ detail: { ...detail, missionPath: 'mpmissions\\other' } });
    expect(result.current.values.missionPath).toBe('mpmissions\\other');
  });

  it('keeps local edits when the refetched detail has the same RCON password and mission path', () => {
    const { result, rerender } = setup();
    act(() => {
      result.current.setField('rconPassword', 'typed-secret');
    });
    rerender({ detail: { ...detail, name: 'Renamed elsewhere' } });
    expect(result.current.values.rconPassword).toBe('typed-secret');
  });

  describe('handleValidatePaths', () => {
    it('sends trimmed paths with the profile path and the mission path', async () => {
      vi.mocked(apiClient.servers.validatePaths).mockResolvedValue(pathsResult);
      const { result } = setup();
      act(() => {
        result.current.setField('installPath', '  D:\\Dayz  ');
        result.current.setField('missionPath', ' mpmissions\\x ');
      });

      act(() => {
        result.current.handleValidatePaths();
      });

      await waitFor(() => expect(result.current.validationResult).toEqual(pathsResult));
      expect(apiClient.servers.validatePaths).toHaveBeenCalledWith(detail.id, {
        installPath: 'D:\\Dayz',
        profilePath: 'profiles',
        missionPath: 'mpmissions\\x',
      });
    });

    it('leaves the mission path out when it is empty', async () => {
      vi.mocked(apiClient.servers.validatePaths).mockResolvedValue(pathsResult);
      const { result } = setup();
      act(() => {
        result.current.setField('missionPath', '   ');
      });

      act(() => {
        result.current.handleValidatePaths();
      });

      await waitFor(() => expect(result.current.validationResult).not.toBeNull());
      expect(apiClient.servers.validatePaths).toHaveBeenCalledWith(detail.id, {
        installPath: detail.installPath,
        profilePath: 'profiles',
      });
    });

    it('ignores a second click while one is in flight', async () => {
      let resolve: (value: ValidateServerPathsResponseDto) => void = _value => undefined;
      vi.mocked(apiClient.servers.validatePaths).mockImplementation(
        () =>
          new Promise<ValidateServerPathsResponseDto>(r => {
            resolve = r;
          }),
      );
      const { result } = setup();

      act(() => {
        result.current.handleValidatePaths();
        result.current.handleValidatePaths();
      });
      await waitFor(() => expect(result.current.isValidating).toBe(true));
      act(() => {
        result.current.handleValidatePaths();
      });

      expect(apiClient.servers.validatePaths).toHaveBeenCalledTimes(1);
      await act(async () => {
        resolve(pathsResult);
      });
      await waitFor(() => expect(result.current.isValidating).toBe(false));
    });

    it('ignores a result that arrives after the form moved to another server', async () => {
      let resolve: (value: ValidateServerPathsResponseDto) => void = _value => undefined;
      vi.mocked(apiClient.servers.validatePaths).mockImplementation(
        () =>
          new Promise<ValidateServerPathsResponseDto>(r => {
            resolve = r;
          }),
      );
      const { result, rerender } = setup();
      act(() => {
        result.current.handleValidatePaths();
      });
      await waitFor(() => expect(apiClient.servers.validatePaths).toHaveBeenCalledTimes(1));

      rerender({ detail: { ...detail, id: '33333333-3333-4333-8333-333333333333' } });
      await act(async () => {
        resolve(pathsResult);
      });

      await waitFor(() => expect(result.current.isValidating).toBe(false));
      expect(result.current.validationResult).toBeNull();
    });

    it('clears the validation result and shows field errors inline without a toast', async () => {
      vi.mocked(apiClient.servers.validatePaths).mockResolvedValueOnce(pathsResult);
      const { result } = setup();
      act(() => {
        result.current.handleValidatePaths();
      });
      await waitFor(() => expect(result.current.validationResult).not.toBeNull());

      vi.mocked(apiClient.servers.validatePaths).mockRejectedValueOnce(
        fieldErrorsApiError('installPath'),
      );
      act(() => {
        result.current.handleValidatePaths();
      });

      await waitFor(() => expect(result.current.errors.installPath).toBeTruthy());
      expect(result.current.validationResult).toBeNull();
      expect(showToast.error).not.toHaveBeenCalled();
    });

    it('toasts Path Validation Failed when the error has no field for this form', async () => {
      vi.mocked(apiClient.servers.validatePaths).mockRejectedValueOnce(
        new ApiError('Boom', 500, {
          statusCode: 500,
          error: 'Internal Server Error',
          errorCode: 'INTERNAL_ERROR',
          message: 'Boom',
        }),
      );
      const { result } = setup();

      act(() => {
        result.current.handleValidatePaths();
      });

      await waitFor(() =>
        expect(showToast.error).toHaveBeenCalledWith(
          'Path Validation Failed',
          expect.anything(),
          undefined,
        ),
      );
      expect(result.current.validationResult).toBeNull();
    });

    it('clears the installPath server error after a successful validation', async () => {
      vi.mocked(apiClient.servers.validatePaths).mockRejectedValueOnce(
        fieldErrorsApiError('installPath'),
      );
      const { result } = setup();
      act(() => {
        result.current.handleValidatePaths();
      });
      await waitFor(() => expect(result.current.errors.installPath).toBeTruthy());

      vi.mocked(apiClient.servers.validatePaths).mockResolvedValueOnce(pathsResult);
      act(() => {
        result.current.handleValidatePaths();
      });

      await waitFor(() => expect(result.current.validationResult).toEqual(pathsResult));
      expect(result.current.errors.installPath).toBeUndefined();
    });
  });

  describe('submit', () => {
    it('does not call onSave when nothing changed', () => {
      const { result, onSave } = setup();
      act(() => {
        result.current.handleSubmit(submitEvent);
      });
      expect(onSave).not.toHaveBeenCalled();
    });

    it('does not call onSave and shows errors for an invalid form', () => {
      const { result, onSave } = setup();
      act(() => {
        result.current.setField('name', '');
      });
      act(() => {
        result.current.handleSubmit(submitEvent);
      });
      expect(onSave).not.toHaveBeenCalled();
      expect(result.current.errors.name).toBe('Server name is required.');
    });

    it('calls onSave with the built payload for a valid form', () => {
      const { result, onSave } = setup();
      act(() => {
        result.current.setField('description', 'Edited');
      });

      act(() => {
        result.current.handleSubmit(submitEvent);
      });

      expect(onSave).toHaveBeenCalledTimes(1);
      const expected = buildUpdateServerPayload(result.current.values, detail, false);
      expect(onSave.mock.calls[0][0]).toEqual(expected);
      expect(expected.description).toBe('Edited');
    });

    it('sends only description and isDefault for a locked server', () => {
      const locked = { ...detail, status: 'running' as const };
      const { result, onSave } = setup(locked);
      act(() => {
        result.current.setField('description', 'Edited');
      });

      act(() => {
        result.current.handleSubmit(submitEvent);
      });

      expect(onSave.mock.calls[0][0]).toEqual({
        description: 'Edited',
        publicAddress: null,
        playerMessageLanguage: 'en-US',
        isDefault: false,
      });
    });

    it('onSaved resets rconPassword, missionPath and launchOptions from the saved server', () => {
      const { result, onSave } = setup();
      act(() => {
        result.current.setField('description', 'Edited');
      });
      act(() => {
        result.current.handleSubmit(submitEvent);
      });
      const callbacks = onSave.mock.calls[0][1] as { onSaved: (saved: ServerDetailDto) => void };

      act(() => {
        callbacks.onSaved({
          ...detail,
          rconPassword: 'saved-secret',
          missionPath: 'mpmissions\\saved',
          launchOptions: { ...EMPTY_LAUNCH_OPTIONS, cpuCount: 8 },
        });
      });

      expect(result.current.values.rconPassword).toBe('saved-secret');
      expect(result.current.values.missionPath).toBe('mpmissions\\saved');
      expect(result.current.values.launchOptions.cpuCount).toBe('8');
    });

    it('callbacks.onError reports field errors and returns true while mounted', () => {
      const { result, onSave } = setup();
      act(() => {
        result.current.setField('description', 'Edited');
      });
      act(() => {
        result.current.handleSubmit(submitEvent);
      });
      const callbacks = onSave.mock.calls[0][1] as { onError: (err: unknown) => boolean };

      let handled = false;
      act(() => {
        handled = callbacks.onError(fieldErrorsApiError('description'));
      });

      expect(handled).toBe(true);
      expect(result.current.errors.description).toBeTruthy();
    });

    it('callbacks.onError returns false after the form unmounted', () => {
      const { result, onSave, unmount } = setup();
      act(() => {
        result.current.setField('description', 'Edited');
      });
      act(() => {
        result.current.handleSubmit(submitEvent);
      });
      const callbacks = onSave.mock.calls[0][1] as { onError: (err: unknown) => boolean };

      unmount();

      expect(callbacks.onError(fieldErrorsApiError('description'))).toBe(false);
    });
  });
});
