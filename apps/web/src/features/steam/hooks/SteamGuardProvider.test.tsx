import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import {
  type Bus,
  CH_1,
  CH_2,
  challenge,
  createBus,
  guardWrapper,
} from './__fixtures__/steam-guard-harness';
import { STEAM_GUARD_LOCAL_GRACE_SECONDS } from './SteamGuardProvider';

describe('SteamGuardProvider', () => {
  let bus: Bus;

  beforeEach(() => {
    vi.clearAllMocks();
    bus = createBus();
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

  it('opens one dialog by itself when a challenge arrives, with no page opening it (AC-1)', () => {
    renderShell();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 45 }));

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByText('45s remaining')).toBeInTheDocument();
  });

  it('closes the dialog when the status event confirms the sign-in (AC-3)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());

    bus.emit('steam.auth.status', { status: 'AUTHENTICATED' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('submits the typed code from the dialog, toasts green and keeps the dialog until confirmed (AC-3)', async () => {
    vi.spyOn(apiClient.steam, 'respondChallenge').mockResolvedValue({
      success: true,
      message: 'ok',
    });
    renderShell();
    bus.emit('steam.auth.challenge', challenge());

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '8k9b2' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /submit/i }));
    });

    expect(apiClient.steam.respondChallenge).toHaveBeenCalledWith({
      challengeId: CH_1,
      code: '8K9B2',
    });
    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps the dialog open and raises a red toast when the server rejects the code (AC-4)', async () => {
    vi.spyOn(apiClient.steam, 'respondChallenge').mockRejectedValue(new Error('Boom'));
    renderShell();
    bus.emit('steam.auth.challenge', challenge());

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ABCDE' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /submit/i }));
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('aborts from the dialog: API call, green toast, dialog gone (AC-5)', async () => {
    vi.spyOn(apiClient.steam, 'abortChallenge').mockResolvedValue({ success: true, message: 'x' });
    renderShell();
    bus.emit('steam.auth.challenge', challenge());

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });

    expect(apiClient.steam.abortChallenge).toHaveBeenCalledWith({ challengeId: CH_1 });
    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the dialog on the expired event (AC-6)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());

    bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the dialog and raises a red toast when the sign-in fails (AC-6)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());

    bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(showToast.error).toHaveBeenCalledTimes(1);
  });

  it('keeps one dialog, for the newer challenge, when a second one replaces the first', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());

    bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2 }));

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  describe('local timeout (AC-9)', () => {
    const timeoutMs = (seconds: number) => (seconds + STEAM_GUARD_LOCAL_GRACE_SECONDS) * 1000;

    it('keeps the dialog just before timeoutSeconds plus grace and clears it at that moment', () => {
      vi.useFakeTimers();
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));

      act(() => {
        vi.advanceTimersByTime(timeoutMs(30) - 1);
      });
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('restarts the timer for a replacement challenge', () => {
      vi.useFakeTimers();
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));
      act(() => {
        vi.advanceTimersByTime(timeoutMs(30) - 1000);
      });

      bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2, timeoutSeconds: 30 }));
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  it('opens the push dialog, with no code field, for a push challenge (AC-11)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge({ type: 'MOBILE_PUSH' }));

    expect(
      screen.getByRole('dialog', { name: 'Steam Mobile Push Confirmation' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('focus fallback when the challenge ends (UX-20)', () => {
    const blurActive = () => (document.activeElement as HTMLElement | null)?.blur();

    it('does not focus <main> when the shell mounts without a challenge', () => {
      renderShell();

      expect(document.querySelector('main')).not.toHaveFocus();
      expect(document.body).toHaveFocus();
    });

    it('focuses <main> when the challenge ends while focus is on the body', () => {
      renderShell();
      bus.emit('steam.auth.challenge', challenge());
      blurActive();

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

      const main = document.querySelector('main');
      expect(main).toHaveFocus();
      expect(main).toHaveAttribute('tabindex', '-1');
    });

    it('leaves focus alone when the challenge ends while focus is on another control', () => {
      const Wrapper = guardWrapper(bus);
      render(
        <Wrapper>
          <button type="button">Elsewhere</button>
          <main />
        </Wrapper>,
      );
      bus.emit('steam.auth.challenge', challenge());
      const other = screen.getByRole('button', { name: 'Elsewhere' });
      other.focus();

      bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

      expect(other).toHaveFocus();
      expect(document.querySelector('main')).not.toHaveAttribute('tabindex');
    });
  });

  it('removes every listener and timer on unmount (AC-10)', () => {
    vi.useFakeTimers();
    const { unmount } = renderShell();
    const baselineTimers = vi.getTimerCount();
    bus.emit('steam.auth.challenge', challenge());
    expect(bus.listenerCount()).toBe(4);
    expect(vi.getTimerCount()).toBeGreaterThan(baselineTimers);

    unmount();
    // Closing the dialog queues a zero-delay task; only a real leak survives it.
    vi.advanceTimersByTime(0);

    expect(bus.listenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });
});
