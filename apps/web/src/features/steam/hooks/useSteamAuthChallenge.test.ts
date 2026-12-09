import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { useNotificationStore } from '../../../core/notifications/notification.store';

import {
  type Bus,
  CH_1,
  CH_2,
  challenge,
  createBus,
  guardWrapper,
  newQueryClient,
} from './__fixtures__/steam-guard-harness';
import { useSteamAuthChallenge } from './useSteamAuthChallenge';

describe('useSteamAuthChallenge on the shared stream', () => {
  let bus: Bus;
  const queryClient = newQueryClient();

  beforeEach(() => {
    vi.clearAllMocks();
    bus = createBus();
    useNotificationStore.setState({ notifications: [] });
    vi.spyOn(showToast, 'success').mockReturnValue('toast-ok');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-err');
    vi.spyOn(showToast, 'info').mockReturnValue('toast-info');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const setup = () =>
    renderHook(() => useSteamAuthChallenge(), { wrapper: guardWrapper(bus, queryClient) });

  it('opens no EventSource of its own (AC-8)', () => {
    const ctor = vi.fn();
    vi.stubGlobal('EventSource', ctor);
    vi.spyOn(apiClient.realtime, 'createTicket');

    const { unmount } = setup();
    bus.emit('steam.auth.challenge', challenge());
    unmount();

    expect(ctor).not.toHaveBeenCalled();
    expect(apiClient.realtime.createTicket).not.toHaveBeenCalled();
  });

  it('is inert outside a provider', async () => {
    const { result } = renderHook(() => useSteamAuthChallenge());

    expect(result.current.activeChallenge).toBeNull();
    expect(result.current.isModalOpen).toBe(false);
    await expect(result.current.respondToChallenge('8K9B2')).resolves.toBeUndefined();
    await expect(result.current.abortChallenge()).resolves.toBeUndefined();
  });

  it.each(['OTP_CODE', 'MOBILE_PUSH'] as const)(
    'holds a %s challenge and raises no info toast and no bell entry (D-3)',
    type => {
      const { result } = setup();

      bus.emit('steam.auth.challenge', challenge({ type }));

      expect(result.current.activeChallenge?.type).toBe(type);
      expect(showToast.info).not.toHaveBeenCalled();
      expect(useNotificationStore.getState().notifications).toEqual([]);
    },
  );

  it('does not open the dialog by itself, only openDialog does (D-8)', () => {
    const { result } = setup();
    bus.emit('steam.auth.challenge', challenge());
    expect(result.current.isModalOpen).toBe(false);

    act(() => result.current.openDialog());

    expect(result.current.isModalOpen).toBe(true);
  });

  it('ignores a challenge payload that fails the contract', () => {
    const { result } = setup();

    bus.emit('steam.auth.challenge', { challengeId: 'not-a-uuid', type: 'OTP_CODE' });
    bus.emit('steam.auth.challenge', 'garbage');

    expect(result.current.activeChallenge).toBeNull();
  });

  it('sends the code with the challenge id and raises a green toast (AC-3)', async () => {
    vi.spyOn(apiClient.steam, 'respondChallenge').mockResolvedValue({
      success: true,
      message: 'ok',
    });
    const { result } = setup();
    bus.emit('steam.auth.challenge', challenge());

    await act(async () => {
      await result.current.respondToChallenge('8K9B2');
    });

    expect(apiClient.steam.respondChallenge).toHaveBeenCalledWith({
      challengeId: CH_1,
      code: '8K9B2',
    });
    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(result.current.activeChallenge).not.toBeNull();
  });

  it('closes the challenge and toasts green when the status event confirms the sign-in (AC-3)', () => {
    const { result } = setup();
    bus.emit('steam.auth.challenge', challenge());
    act(() => result.current.openDialog());

    bus.emit('steam.auth.status', { status: 'AUTHENTICATED' });

    expect(result.current.activeChallenge).toBeNull();
    expect(result.current.isModalOpen).toBe(false);
    expect(showToast.success).toHaveBeenCalledTimes(1);
  });

  it('keeps the challenge on a non-final status event', () => {
    const { result } = setup();
    bus.emit('steam.auth.challenge', challenge());

    bus.emit('steam.auth.status', { status: 'UNAUTHENTICATED' });

    expect(result.current.activeChallenge).not.toBeNull();
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('aborts: clears the challenge, calls the API and toasts green (AC-5)', async () => {
    vi.spyOn(apiClient.steam, 'abortChallenge').mockResolvedValue({ success: true, message: 'x' });
    const { result } = setup();
    bus.emit('steam.auth.challenge', challenge({ type: 'MOBILE_PUSH', timeoutSeconds: 60 }));

    await act(async () => {
      await result.current.abortChallenge();
    });

    expect(apiClient.steam.abortChallenge).toHaveBeenCalledWith({ challengeId: CH_1 });
    expect(result.current.activeChallenge).toBeNull();
    expect(showToast.success).toHaveBeenCalledTimes(1);
  });

  it('does nothing when respond or abort is called without a challenge', async () => {
    vi.spyOn(apiClient.steam, 'respondChallenge');
    vi.spyOn(apiClient.steam, 'abortChallenge');
    const { result } = setup();

    await act(async () => {
      await result.current.respondToChallenge('8K9B2');
      await result.current.abortChallenge();
    });

    expect(apiClient.steam.respondChallenge).not.toHaveBeenCalled();
    expect(apiClient.steam.abortChallenge).not.toHaveBeenCalled();
  });

  describe('challenge expiry (AC-6)', () => {
    it('clears the challenge and the dialog on a matching expired event', () => {
      const { result } = setup();
      bus.emit('steam.auth.challenge', challenge());
      act(() => result.current.openDialog());

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

      expect(result.current.activeChallenge).toBeNull();
      expect(result.current.isModalOpen).toBe(false);
    });

    it('keeps a newer challenge when an older one expires', () => {
      const { result } = setup();
      bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2 }));

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

      expect(result.current.activeChallenge?.challengeId).toBe(CH_2);
    });

    it('clears the challenge when the expired event carries no id', () => {
      const { result } = setup();
      bus.emit('steam.auth.challenge', challenge());

      bus.emit('steam.auth.challenge.expired', {});

      expect(result.current.activeChallenge).toBeNull();
    });
  });
});
