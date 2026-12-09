import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { i18n } from '../../../core/i18n/i18n';
import { useNotificationStore } from '../../../core/notifications/notification.store';
import { SteamGuardNotice } from '../components/SteamGuardNotice';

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
        <SteamGuardNotice />
        <main />
      </Wrapper>,
    );
  };

  const openDialog = () => fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  describe('dialog countdown starts from the time left since arrival', () => {
    it('shows the full timeoutSeconds when opened immediately', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 90 }));

      openDialog();

      expect(screen.getByText('90s remaining')).toBeInTheDocument();
    });

    it.each([
      ['timeoutSeconds minus the elapsed time when opened late', 90, 13_000, '77s remaining'],
      ['a partial second rounded up', 90, 13_500, '77s remaining'],
      ['no less than 1 second', 30, 31_500, '1s remaining'],
    ])('shows %s', (_name, timeoutSeconds, elapsedMs, text) => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds }));
      advance(elapsedMs);

      openDialog();

      expect(screen.getByText(text)).toBeInTheDocument();
    });

    it('measures from the latest challenge, not an older one', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 90 }));
      advance(20_000);
      bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2, timeoutSeconds: 90 }));
      advance(5_000);

      openDialog();

      expect(screen.getByText('85s remaining')).toBeInTheDocument();
    });

    it('still gives one dialog when opened twice', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge());

      openDialog();
      openDialog();

      expect(screen.getAllByRole('dialog')).toHaveLength(1);
    });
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
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('raises it on an expired event with no id', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge());

      bus.emit('steam.auth.challenge.expired', {});

      expectOneExpiredFeedback();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('raises it when the local timer ends the challenge', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));

      advance((30 + STEAM_GUARD_LOCAL_GRACE_SECONDS) * 1000 - 1);
      expect(showToast.error).not.toHaveBeenCalled();
      advance(1);

      expectOneExpiredFeedback();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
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
      openDialog();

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
      expect(screen.getByRole('status')).toBeInTheDocument();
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
      openDialog();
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
