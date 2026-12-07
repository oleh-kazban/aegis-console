import { createElement, type ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { useSteamAuthChallenge } from './useSteamAuthChallenge';

class MockEventSource {
  public static readonly instances: MockEventSource[] = [];
  public close = vi.fn();
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();

  constructor() {
    MockEventSource.instances.push(this);
  }

  public addEventListener(event: string, cb: (e: MessageEvent) => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), cb]);
  }

  public emit(event: string, data: unknown) {
    for (const cb of this.listeners.get(event) ?? []) {
      cb({ data: JSON.stringify(data) } as MessageEvent);
    }
  }
}

// An error without an error code, so the toast falls back to the action's own title.
const serverError = () => new Error('Boom');

describe('useSteamAuthChallenge action failures', () => {
  const originalEventSource = globalThis.EventSource;
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    MockEventSource.instances.length = 0;
    globalThis.EventSource = MockEventSource as unknown as typeof EventSource;
    vi.spyOn(showToast, 'success').mockReturnValue('toast-ok');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-err');
    vi.spyOn(showToast, 'info').mockReturnValue('toast-info');
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt');
    vi.spyOn(apiClient.realtime, 'createTicket').mockResolvedValue({
      ticket: 'ticket',
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
    });
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => {
    globalThis.EventSource = originalEventSource;
  });

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  const openChallenge = async () => {
    const hook = renderHook(() => useSteamAuthChallenge(), { wrapper });
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    act(() => {
      MockEventSource.instances[0].emit('steam.auth.challenge', {
        challengeId: 'ch-1',
        type: 'OTP_CODE',
        timeoutSeconds: 90,
        createdAt: new Date().toISOString(),
      });
    });
    return hook;
  };

  it('raises a red "Failed to Submit 2FA Code" toast and rethrows when the code is rejected', async () => {
    const error = serverError();
    vi.spyOn(apiClient.steam, 'respondChallenge').mockRejectedValue(error);
    const { result } = await openChallenge();

    await act(async () => {
      await expect(result.current.respondToChallenge('12345')).rejects.toBe(error);
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showToast.error).mock.calls[0]?.[0]).toBe('Failed to Submit 2FA Code');
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('raises a red "Failed to Cancel Challenge" toast without rethrowing when the abort fails', async () => {
    vi.spyOn(apiClient.steam, 'abortChallenge').mockRejectedValue(serverError());
    const { result } = await openChallenge();

    await act(async () => {
      await expect(result.current.abortChallenge()).resolves.toBeUndefined();
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showToast.error).mock.calls[0]?.[0]).toBe('Failed to Cancel Challenge');
    expect(result.current.activeChallenge).toBeNull();
  });
});
