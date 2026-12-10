import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { i18n } from '../../../core/i18n/i18n';
import { useNotificationStore } from '../../../core/notifications/notification.store';

import {
  type Bus,
  CH_1,
  CH_2,
  challenge,
  createBus,
  guardWrapper,
} from './__fixtures__/steam-guard-harness';
import { STEAM_GUARD_LOCAL_GRACE_SECONDS } from './SteamGuardProvider';

describe('SteamGuardProvider countdown and expiry feedback (revision 2)', () => {
  let bus: Bus;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    bus = createBus();
    useNotificationStore.setState({ notifications: [] });
    vi.spyOn(showToast, 'success').mockReturnValue('toast-ok');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-err');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const renderShell = () => {
    const Wrapper = guardWrapper(bus);
    return render(
      <Wrapper>
        <main />
      </Wrapper>,
    );
  };

  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it('restarts the countdown for a challenge that replaces an older one', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 90 }));
    advance(20_000);

    bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2, timeoutSeconds: 90 }));

    expect(screen.getByText('90s remaining')).toBeInTheDocument();
  });

  describe('expiry of an unanswered challenge', () => {
    const expectedTitle = () => i18n.t('steam.toasts.challengeExpiredTitle');
    const expectOneExpiredFeedback = () => {
      expect(showToast.error).toHaveBeenCalledTimes(1);
      expect(vi.mocked(showToast.error).mock.calls[0]?.[0]).toBe(expectedTitle());
      const entries = useNotificationStore.getState().notifications;
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        id: 'steam.auth.expired',
        title: expectedTitle(),
        severity: 'danger',
      });
    };

    it('raises a red toast and a bell entry on a matching expired event', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge());

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

      expectOneExpiredFeedback();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('raises it on an expired event with no id', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge());

      bus.emit('steam.auth.challenge.expired', {});

      expectOneExpiredFeedback();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('raises it when the local timer ends the challenge', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));

      advance((30 + STEAM_GUARD_LOCAL_GRACE_SECONDS) * 1000 - 1);
      expect(showToast.error).not.toHaveBeenCalled();
      advance(1);

      expectOneExpiredFeedback();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('gives one toast when the event and the timer both fire', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });
      advance(60_000);

      expectOneExpiredFeedback();
      expect(showToast.error).toHaveBeenCalledTimes(1);
    });

    it('closes an open dialog with the same feedback', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge());

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expectOneExpiredFeedback();
    });

    it('raises nothing for an expired event with a different id, and keeps the challenge', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2 }));

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

      expect(showToast.error).not.toHaveBeenCalled();
      expect(useNotificationStore.getState().notifications).toEqual([]);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('raises nothing when there is no challenge', () => {
      renderShell();

      bus.emit('steam.auth.challenge.expired', {});

      expect(showToast.error).not.toHaveBeenCalled();
    });

    it('raises nothing after the user aborted, when the server expired event then arrives', async () => {
      vi.spyOn(apiClient.steam, 'abortChallenge').mockResolvedValue({
        success: true,
        message: 'x',
      });
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      });

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });
      advance(60_000);

      expect(showToast.error).not.toHaveBeenCalled();
      expect(useNotificationStore.getState().notifications).toEqual([]);
    });

    it('raises nothing after the status event AUTHENTICATED', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));

      bus.emit('steam.auth.status', { status: 'AUTHENTICATED' });
      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });
      advance(60_000);

      expect(showToast.error).not.toHaveBeenCalled();
      expect(useNotificationStore.getState().notifications).toEqual([]);
    });

    it('raises only the sign-in failure feedback after steam.auth.failed', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));

      bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });
      advance(60_000);

      expect(showToast.error).toHaveBeenCalledTimes(1);
      expect(vi.mocked(showToast.error).mock.calls[0]?.[0]).toBe('Steam Password Rejected');
      const entries = useNotificationStore.getState().notifications;
      expect(entries).toHaveLength(1);
      expect(entries[0]?.id).toBe('steam.auth.failed');
    });
  });
});
