import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { SteamDiagnosticsResultDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { useSteamSessionActions } from './useSteamSessionActions';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      steam: { clearSession: vi.fn(), loginSession: vi.fn(), runDiagnostics: vi.fn() },
    },
  };
});

const diagnostics: SteamDiagnosticsResultDto = {
  success: true,
  steamCmdValid: true,
  steamCmdVersion: '1',
  workshopPathWritable: true,
  workshopFreeBytes: 1,
  metaPathWritable: true,
  metaFreeBytes: 1,
  connectionSuccess: true,
  latencyMs: 1,
  logs: [],
  timestamp: '2026-01-01T00:00:00.000Z',
};

describe('useSteamSessionActions', () => {
  let queryClient: QueryClient;
  const clearAuthFailure = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('s');
    vi.spyOn(showToast, 'error').mockReturnValue('e');
    vi.spyOn(showToast, 'info').mockReturnValue('i');
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    vi.mocked(apiClient.steam.clearSession).mockResolvedValue({ success: true, message: 'ok' });
    vi.mocked(apiClient.steam.loginSession).mockResolvedValue({ success: true, message: 'ok' });
    vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({ ...diagnostics });
  });

  const setup = () =>
    renderHook(() => useSteamSessionActions({ clearAuthFailure }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });

  it('clears the session, invalidates settings and toasts success', async () => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = setup();
    act(() => result.current.handleClearSession());
    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
    expect(apiClient.steam.clearSession).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['steam-settings'] });
  });

  it('ignores a second clear while one is in flight', async () => {
    let resolve: () => void = () => undefined;
    vi.mocked(apiClient.steam.clearSession).mockReturnValue(
      new Promise(r => {
        resolve = () => r({ success: true, message: 'ok' });
      }),
    );
    const { result } = setup();
    act(() => result.current.handleClearSession());
    act(() => result.current.handleClearSession());
    await waitFor(() => expect(apiClient.steam.clearSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.isClearingSession).toBe(true));
    await act(async () => resolve());
  });

  it('raises a red toast when clearing fails', async () => {
    vi.mocked(apiClient.steam.clearSession).mockRejectedValueOnce(new Error('nope'));
    const { result } = setup();
    act(() => result.current.handleClearSession());
    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Failed to Clear Session Tokens',
        expect.any(String),
        undefined,
      ),
    );
  });

  it('clears the auth failure before logging in and toasts the info message', async () => {
    const { result } = setup();
    act(() => result.current.handleLoginSession());
    expect(clearAuthFailure).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(showToast.info).toHaveBeenCalledWith(
        'Authentication Initiated',
        expect.any(String),
        undefined,
      ),
    );
    expect(apiClient.steam.loginSession).toHaveBeenCalledTimes(1);
  });

  it('ignores a second login while one is in flight', async () => {
    let resolve: () => void = () => undefined;
    vi.mocked(apiClient.steam.loginSession).mockReturnValue(
      new Promise(r => {
        resolve = () => r({ success: true, message: 'ok' });
      }),
    );
    const { result } = setup();
    act(() => result.current.handleLoginSession());
    act(() => result.current.handleLoginSession());
    await waitFor(() => expect(apiClient.steam.loginSession).toHaveBeenCalledTimes(1));
    expect(clearAuthFailure).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
  });

  it('raises a red toast when login fails', async () => {
    vi.mocked(apiClient.steam.loginSession).mockRejectedValueOnce(new Error('nope'));
    const { result } = setup();
    act(() => result.current.handleLoginSession());
    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Failed to Initiate Steam Login',
        expect.any(String),
        undefined,
      ),
    );
  });

  it('opens the modal with no result on run, then stores the result and toasts success', async () => {
    let resolve: (r: SteamDiagnosticsResultDto) => void = _r => undefined;
    vi.mocked(apiClient.steam.runDiagnostics).mockReturnValue(
      new Promise<SteamDiagnosticsResultDto>(r => {
        resolve = r;
      }),
    );
    const { result } = setup();
    expect(result.current.isDiagOpen).toBe(false);
    expect(result.current.diagResult).toBeNull();

    act(() => result.current.handleRunDiagnostics());
    await waitFor(() => expect(result.current.isDiagOpen).toBe(true));
    expect(result.current.isRunningDiagnostics).toBe(true);
    expect(showToast.info).toHaveBeenCalledWith(
      'Diagnostics Initiated',
      expect.any(String),
      undefined,
    );

    await act(async () => resolve(diagnostics));
    await waitFor(() => expect(result.current.diagResult).toEqual(diagnostics));
    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('raises the Diagnostics Issues Detected toast when the result is unsuccessful', async () => {
    vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({
      ...diagnostics,
      success: false,
    });
    const { result } = setup();
    act(() => result.current.handleRunDiagnostics());
    await waitFor(() => expect(result.current.diagResult?.success).toBe(false));
    expect(showToast.error).toHaveBeenCalledWith(
      'Diagnostics Issues Detected',
      'Diagnostics completed with issues. Review individual checks and execution logs below.',
      undefined,
    );
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('clears the previous result when diagnostics run again', async () => {
    const { result } = setup();
    act(() => result.current.handleRunDiagnostics());
    await waitFor(() => expect(result.current.diagResult).not.toBeNull());

    vi.mocked(apiClient.steam.runDiagnostics).mockReturnValue(new Promise(() => undefined));
    act(() => result.current.handleRunDiagnostics());
    await waitFor(() => expect(result.current.diagResult).toBeNull());
  });

  it('closeDiag closes the modal', async () => {
    const { result } = setup();
    act(() => result.current.handleRunDiagnostics());
    await waitFor(() => expect(result.current.isDiagOpen).toBe(true));
    act(() => result.current.closeDiag());
    expect(result.current.isDiagOpen).toBe(false);
  });

  it('raises a red toast when diagnostics fail to run', async () => {
    vi.mocked(apiClient.steam.runDiagnostics).mockRejectedValueOnce(new Error('nope'));
    const { result } = setup();
    act(() => result.current.handleRunDiagnostics());
    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Failed to Run SteamCMD Diagnostics',
        expect.any(String),
        undefined,
      ),
    );
  });

  describe('a stale page sends an action while SteamCMD is unset (AC-9)', () => {
    const refusal = () =>
      new ApiError('The SteamCMD path is not configured.', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: 'The SteamCMD path is not configured.',
      });

    it.each([
      ['clear', 'clearSession', 'handleClearSession'],
      ['login', 'loginSession', 'handleLoginSession'],
      ['diagnostics', 'runDiagnostics', 'handleRunDiagnostics'],
    ] as const)('raises a red toast for the 409 refusal of %s', async (_n, endpoint, handler) => {
      vi.mocked(apiClient.steam[endpoint]).mockRejectedValueOnce(refusal());
      const { result } = setup();

      act(() => result.current[handler]());

      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      expect(showToast.success).not.toHaveBeenCalled();
    });
  });
});
