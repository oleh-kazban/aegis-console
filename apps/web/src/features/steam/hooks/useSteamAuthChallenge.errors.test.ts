import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { useNotificationStore } from '../../../core/notifications/notification.store';

import {
  type Bus,
  challenge,
  createBus,
  guardWrapper,
  newQueryClient,
} from './__fixtures__/steam-guard-harness';
import { useSteamAuthChallenge } from './useSteamAuthChallenge';

// An error without an error code, so the toast falls back to the action's own title.
const serverError = () => new Error('Boom');

describe('useSteamAuthChallenge action failures and sign-in failure events', () => {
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

  const setup = () =>
    renderHook(() => useSteamAuthChallenge(), { wrapper: guardWrapper(bus, queryClient) });

  const openChallenge = () => {
    const hook = setup();
    bus.emit('steam.auth.challenge', challenge());
    act(() => hook.result.current.openDialog());
    return hook;
  };

  it('raises a red "Failed to Submit 2FA Code" toast, rethrows and keeps the dialog open when the code is rejected (AC-4)', async () => {
    const error = serverError();
    vi.spyOn(apiClient.steam, 'respondChallenge').mockRejectedValue(error);
    const { result } = openChallenge();

    await act(async () => {
      await expect(result.current.respondToChallenge('12345')).rejects.toBe(error);
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showToast.error).mock.calls[0]?.[0]).toBe('Failed to Submit 2FA Code');
    expect(showToast.success).not.toHaveBeenCalled();
    expect(result.current.activeChallenge).not.toBeNull();
    expect(result.current.isModalOpen).toBe(true);
  });

  it('raises a red "Failed to Cancel Challenge" toast without rethrowing when the abort fails (AC-5)', async () => {
    vi.spyOn(apiClient.steam, 'abortChallenge').mockRejectedValue(serverError());
    const { result } = openChallenge();

    await act(async () => {
      await expect(result.current.abortChallenge()).resolves.toBeUndefined();
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showToast.error).mock.calls[0]?.[0]).toBe('Failed to Cancel Challenge');
    expect(showToast.success).not.toHaveBeenCalled();
    expect(result.current.activeChallenge).toBeNull();
  });

  describe('steam.auth.failed (AC-6)', () => {
    it('shows a red toast with the catalog text for STEAM_PASSWORD_REJECTED and stores the failure', () => {
      const { result } = setup();

      bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

      expect(showToast.error).toHaveBeenCalledTimes(1);
      expect(showToast.error).toHaveBeenCalledWith(
        'Steam Password Rejected',
        'Steam did not accept the stored password. Update the password and sign in again.',
        undefined,
      );
      expect(result.current.authFailure).toEqual({ code: 'STEAM_PASSWORD_REJECTED' });
    });

    it('adds one danger bell entry, and a repeat replaces it', () => {
      setup();

      bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
      bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

      const entries = useNotificationStore.getState().notifications;
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        title: 'Steam Password Rejected',
        severity: 'danger',
        read: false,
      });
    });

    it('shows the reason in the toast and the state for STEAM_LOGIN_FAILED', () => {
      const { result } = setup();

      bus.emit('steam.auth.failed', { code: 'STEAM_LOGIN_FAILED', reason: 'Rate Limit Exceeded' });

      const [title, description] = vi.mocked(showToast.error).mock.calls[0] ?? [];
      expect(title).toBe('Steam Sign-in Failed');
      expect(description).toContain('Rate Limit Exceeded');
      expect(result.current.authFailure?.reason).toBe('Rate Limit Exceeded');
    });

    it.each([
      ['an unknown code', { code: 'SOMETHING_ELSE' }],
      ['a retired code', { code: 'STEAM_LOGIN_PROMPT_TIMEOUT' }],
      ['an empty payload', {}],
      ['a non-object payload', 'not json'],
    ])('ignores %s: no toast, no state, no bell entry', (_name, payload) => {
      const { result } = setup();

      bus.emit('steam.auth.failed', payload);

      expect(showToast.error).not.toHaveBeenCalled();
      expect(result.current.authFailure).toBeNull();
      expect(useNotificationStore.getState().notifications).toEqual([]);
    });

    it('closes an open challenge and dialog when the sign-in fails', () => {
      const { result } = openChallenge();

      bus.emit('steam.auth.failed', { code: 'STEAM_LOGIN_FAILED', reason: 'Access Denied' });

      expect(result.current.activeChallenge).toBeNull();
      expect(result.current.isModalOpen).toBe(false);
    });

    it('refreshes the settings query when the sign-in fails', () => {
      setup();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

      expect(invalidate).toHaveBeenCalled();
    });

    it('clearAuthFailure resets the failure', () => {
      const { result } = setup();
      bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

      act(() => result.current.clearAuthFailure());

      expect(result.current.authFailure).toBeNull();
    });

    it.each(['AUTHENTICATED', 'CHALLENGE_REQUIRED'])(
      'clears the failure when steam.auth.status is %s',
      status => {
        const { result } = setup();
        bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

        bus.emit('steam.auth.status', { status });

        expect(result.current.authFailure).toBeNull();
      },
    );

    it('keeps the failure when steam.auth.status is UNAUTHENTICATED', () => {
      const { result } = setup();
      bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

      bus.emit('steam.auth.status', { status: 'UNAUTHENTICATED' });

      expect(result.current.authFailure?.code).toBe('STEAM_PASSWORD_REJECTED');
    });
  });
});
