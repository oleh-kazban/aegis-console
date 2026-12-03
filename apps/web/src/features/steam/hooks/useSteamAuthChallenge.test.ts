import { createElement, type ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { useNotificationStore } from '../../../core/notifications/notification.store';

import { useSteamAuthChallenge } from './useSteamAuthChallenge';

class MockEventSource {
  public static readonly instances: MockEventSource[] = [];
  public url: string;
  public close = vi.fn();
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  public addEventListener(event: string, cb: (e: MessageEvent) => void) {
    const existing = this.listeners.get(event) ?? [];
    existing.push(cb);
    this.listeners.set(event, existing);
  }

  public emit(event: string, data: unknown) {
    const callbacks = this.listeners.get(event) ?? [];
    const msgEvent = {
      data: typeof data === 'string' ? data : JSON.stringify(data),
    } as MessageEvent;
    for (const cb of callbacks) {
      cb(msgEvent);
    }
  }
}

describe('useSteamAuthChallenge (QA-04)', () => {
  let queryClient: QueryClient;
  const originalEventSource = globalThis.EventSource;

  beforeEach(() => {
    vi.clearAllMocks();
    MockEventSource.instances.length = 0;
    useNotificationStore.setState({ notifications: [] });
    globalThis.EventSource = MockEventSource as unknown as typeof EventSource;

    vi.spyOn(showToast, 'success').mockReturnValue('toast-ok');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-err');
    vi.spyOn(showToast, 'info').mockReturnValue('toast-info');

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  });

  afterEach(() => {
    globalThis.EventSource = originalEventSource;
  });

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  const mockTicket = (ticket = 'single-use-ticket') =>
    vi.spyOn(apiClient.realtime, 'createTicket').mockResolvedValue({
      ticket,
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
    });

  it('opens the stream with a single-use ticket, never the access token (DSM-00348)', async () => {
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt-token-abc');
    mockTicket('ticket/1');

    const { unmount } = renderHook(() => useSteamAuthChallenge(), { wrapper });

    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    expect(MockEventSource.instances[0].url).toBe('/api/v1/realtime/sse?ticket=ticket%2F1');
    expect(MockEventSource.instances[0].url).not.toContain('jwt-token-abc');

    unmount();
    expect(MockEventSource.instances[0].close).toHaveBeenCalledTimes(1);
  });

  it('opens no stream while signed out', async () => {
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue(null);
    const createTicket = vi.spyOn(apiClient.realtime, 'createTicket');

    renderHook(() => useSteamAuthChallenge(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });

    expect(createTicket).not.toHaveBeenCalled();
    expect(MockEventSource.instances).toHaveLength(0);
  });

  it('opens nothing when unmounted before the ticket arrives', async () => {
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt');
    mockTicket();

    const { unmount } = renderHook(() => useSteamAuthChallenge(), { wrapper });
    unmount();
    await act(async () => {
      await Promise.resolve();
    });

    expect(MockEventSource.instances).toHaveLength(0);
  });

  it('survives an EventSource that cannot be created', async () => {
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt');
    mockTicket();
    globalThis.EventSource = class {
      constructor() {
        throw new ReferenceError('EventSource is not defined');
      }
    } as unknown as typeof EventSource;

    const { result, unmount } = renderHook(() => useSteamAuthChallenge(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.isModalOpen).toBe(false);
    unmount();
  });

  it.each(['OTP_CODE', 'MOBILE_PUSH'] as const)(
    'raises an info toast for a %s challenge and adds no bell entry (R-NTF-5)',
    async type => {
      vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt-1');
      mockTicket();
      renderHook(() => useSteamAuthChallenge(), { wrapper });
      await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));

      act(() => {
        MockEventSource.instances[0].emit('steam.auth.challenge', {
          challengeId: 'ch-n',
          type,
          timeoutSeconds: 90,
          createdAt: new Date().toISOString(),
        });
      });

      expect(showToast.info).toHaveBeenCalledTimes(1);
      expect(useNotificationStore.getState().notifications).toEqual([]);
    },
  );

  it('handles steam.auth.challenge, steam.auth.challenge.expired, steam.auth.status events, and respond/abort actions', async () => {
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt-1');
    mockTicket();
    vi.spyOn(apiClient.steam, 'respondChallenge').mockResolvedValue({
      success: true,
      message: 'ok',
    });
    vi.spyOn(apiClient.steam, 'abortChallenge').mockResolvedValue({
      success: true,
      message: 'aborted',
    });

    const { result } = renderHook(() => useSteamAuthChallenge(), { wrapper });
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    const es = MockEventSource.instances[0];

    act(() => {
      es.emit('steam.auth.challenge', {
        challengeId: 'ch-1',
        type: 'OTP_CODE',
        timeoutSeconds: 90,
        createdAt: new Date().toISOString(),
      });
    });

    expect(result.current.isModalOpen).toBe(true);
    expect(result.current.activeChallenge?.challengeId).toBe('ch-1');

    await act(async () => {
      await result.current.respondToChallenge('8K9B2');
    });
    expect(apiClient.steam.respondChallenge).toHaveBeenCalledWith({
      challengeId: 'ch-1',
      code: '8K9B2',
    });

    // Test expired event for matching challengeId
    act(() => {
      es.emit('steam.auth.challenge.expired', { challengeId: 'ch-1' });
    });
    expect(result.current.activeChallenge).toBeNull();

    // Test MOBILE_PUSH challenge + abortChallenge + AUTHENTICATED status
    act(() => {
      es.emit('steam.auth.challenge', {
        challengeId: 'ch-2',
        type: 'MOBILE_PUSH',
        timeoutSeconds: 60,
        createdAt: new Date().toISOString(),
      });
    });
    expect(result.current.activeChallenge?.challengeId).toBe('ch-2');

    await act(async () => {
      await result.current.abortChallenge();
    });
    expect(apiClient.steam.abortChallenge).toHaveBeenCalledWith({ challengeId: 'ch-2' });
    expect(result.current.activeChallenge).toBeNull();

    act(() => {
      es.emit('steam.auth.status', { status: 'AUTHENTICATED' });
    });
    expect(showToast.success).toHaveBeenCalled();
  });

  describe('steam.auth.failed (AC-9, AC-10, AC-11, AC-12)', () => {
    const setup = async () => {
      vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt-f');
      mockTicket();
      const hook = renderHook(() => useSteamAuthChallenge(), { wrapper });
      await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
      return { ...hook, es: MockEventSource.instances[0] };
    };

    it('shows a red toast with the catalog text for STEAM_PASSWORD_REJECTED and stores the failure', async () => {
      const { result, es } = await setup();

      act(() => {
        es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
      });

      expect(showToast.error).toHaveBeenCalledTimes(1);
      expect(showToast.error).toHaveBeenCalledWith(
        'Steam Password Rejected',
        'Steam did not accept the stored password. Update the password and sign in again.',
        undefined,
      );
      expect(result.current.authFailure).toEqual(
        expect.objectContaining({ code: 'STEAM_PASSWORD_REJECTED' }),
      );
    });

    it('adds one danger bell entry with the catalog text, and a repeat replaces it (Q1)', async () => {
      const { es } = await setup();

      act(() => {
        es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
        es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
      });

      const entries = useNotificationStore.getState().notifications;
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        title: 'Steam Password Rejected',
        description:
          'Steam did not accept the stored password. Update the password and sign in again.',
        severity: 'danger',
        read: false,
      });
    });

    it('adds no bell entry for an ignored or malformed payload', async () => {
      const { es } = await setup();

      act(() => {
        es.emit('steam.auth.failed', 'not json');
        es.emit('steam.auth.failed', { code: 'SOMETHING_ELSE' });
      });

      expect(useNotificationStore.getState().notifications).toEqual([]);
    });

    it.each(['STEAM_LOGIN_PROMPT_TIMEOUT', 'VALIDATION_FAILED'])(
      'ignores the retired code %s: no toast, no state',
      async code => {
        const { result, es } = await setup();

        act(() => {
          es.emit('steam.auth.failed', { code });
        });

        expect(showToast.error).not.toHaveBeenCalled();
        expect(result.current.authFailure).toBeNull();
      },
    );

    it('shows the reason in the red toast and in the state for STEAM_LOGIN_FAILED', async () => {
      const { result, es } = await setup();

      act(() => {
        es.emit('steam.auth.failed', { code: 'STEAM_LOGIN_FAILED', reason: 'Rate Limit Exceeded' });
      });

      expect(showToast.error).toHaveBeenCalledTimes(1);
      const [title, description] = vi.mocked(showToast.error).mock.calls[0] ?? [];
      expect(title).toBe('Steam Sign-in Failed');
      expect(description).toContain('Rate Limit Exceeded');
      expect(result.current.authFailure).toEqual({
        code: 'STEAM_LOGIN_FAILED',
        reason: 'Rate Limit Exceeded',
      });
    });

    it('closes an open challenge when the sign-in fails', async () => {
      const { result, es } = await setup();
      act(() => {
        es.emit('steam.auth.challenge', {
          challengeId: 'ch-9',
          type: 'OTP_CODE',
          timeoutSeconds: 90,
          createdAt: new Date().toISOString(),
        });
      });
      expect(result.current.isModalOpen).toBe(true);

      act(() => {
        es.emit('steam.auth.failed', { code: 'STEAM_LOGIN_FAILED', reason: 'Access Denied' });
      });

      expect(result.current.activeChallenge).toBeNull();
      expect(result.current.isModalOpen).toBe(false);
    });

    it('refreshes the settings query when the sign-in fails', async () => {
      const { es } = await setup();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      act(() => {
        es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
      });

      expect(invalidate).toHaveBeenCalled();
    });

    it('ignores a malformed or unknown payload: no toast, no state', async () => {
      const { result, es } = await setup();

      act(() => {
        es.emit('steam.auth.failed', 'not json');
        es.emit('steam.auth.failed', { code: 'SOMETHING_ELSE' });
        es.emit('steam.auth.failed', {});
      });

      expect(showToast.error).not.toHaveBeenCalled();
      expect(result.current.authFailure).toBeNull();
    });

    it('clearAuthFailure resets the failure', async () => {
      const { result, es } = await setup();
      act(() => {
        es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
      });
      expect(result.current.authFailure).not.toBeNull();

      act(() => {
        result.current.clearAuthFailure();
      });

      expect(result.current.authFailure).toBeNull();
    });

    it.each(['AUTHENTICATED', 'CHALLENGE_REQUIRED'])(
      'clears the failure when steam.auth.status is %s',
      async status => {
        const { result, es } = await setup();
        act(() => {
          es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
        });

        act(() => {
          es.emit('steam.auth.status', { status });
        });

        expect(result.current.authFailure).toBeNull();
      },
    );

    it('keeps the failure when steam.auth.status is UNAUTHENTICATED', async () => {
      const { result, es } = await setup();
      act(() => {
        es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
      });

      act(() => {
        es.emit('steam.auth.status', { status: 'UNAUTHENTICATED' });
      });

      expect(result.current.authFailure?.code).toBe('STEAM_PASSWORD_REJECTED');
    });
  });
});
