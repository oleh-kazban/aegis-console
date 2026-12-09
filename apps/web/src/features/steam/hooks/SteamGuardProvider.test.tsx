import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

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
        <SteamGuardNotice />
        <main />
      </Wrapper>,
    );
  };

  it('shows exactly one notice and no dialog when a challenge arrives (AC-1)', () => {
    renderShell();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    bus.emit('steam.auth.challenge', challenge());

    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens one dialog with the countdown from timeoutSeconds when the notice action is used (AC-2)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 45 }));

    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByText(/45/)).toBeInTheDocument();
  });

  it('closes the notice and the dialog when the status event confirms the sign-in (AC-3)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());
    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    bus.emit('steam.auth.status', { status: 'AUTHENTICATED' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('submits the typed code from the dialog, toasts green and keeps the dialog until confirmed (AC-3)', async () => {
    vi.spyOn(apiClient.steam, 'respondChallenge').mockResolvedValue({
      success: true,
      message: 'ok',
    });
    renderShell();
    bus.emit('steam.auth.challenge', challenge());
    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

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
    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ABCDE' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /submit/i }));
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('aborts from the dialog: API call, green toast, notice and dialog gone (AC-5)', async () => {
    vi.spyOn(apiClient.steam, 'abortChallenge').mockResolvedValue({ success: true, message: 'x' });
    renderShell();
    bus.emit('steam.auth.challenge', challenge());
    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });

    expect(apiClient.steam.abortChallenge).toHaveBeenCalledWith({ challengeId: CH_1 });
    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('closes the notice and an open dialog on the expired event (AC-6)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());
    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('closes the notice and dialog and raises a red toast when the sign-in fails (AC-6)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());
    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    bus.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(showToast.error).toHaveBeenCalledTimes(1);
  });

  it('does not reopen the dialog for a newer challenge after the older one was opened (one dialog per challenge id)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge());
    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2 }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  describe('local timeout (AC-9)', () => {
    const timeoutMs = (seconds: number) => (seconds + STEAM_GUARD_LOCAL_GRACE_SECONDS) * 1000;

    it('keeps the notice just before timeoutSeconds plus grace and clears it at that moment', () => {
      vi.useFakeTimers();
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));

      act(() => vi.advanceTimersByTime(timeoutMs(30) - 1));
      expect(screen.getByRole('status')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(1));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('restarts the timer for a replacement challenge', () => {
      vi.useFakeTimers();
      renderShell();
      bus.emit('steam.auth.challenge', challenge({ timeoutSeconds: 30 }));
      act(() => vi.advanceTimersByTime(timeoutMs(30) - 1000));

      bus.emit('steam.auth.challenge', challenge({ challengeId: CH_2, timeoutSeconds: 30 }));
      act(() => vi.advanceTimersByTime(5000));

      expect(screen.getByRole('status')).toBeInTheDocument();
    });
  });

  it('shows the push wording and the same close rules for a push challenge (AC-11)', () => {
    renderShell();
    bus.emit('steam.auth.challenge', challenge({ type: 'MOBILE_PUSH' }));

    expect(screen.queryByRole('button', { name: 'Enter code' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    bus.emit('steam.auth.challenge.expired', { challengeId: CH_1 });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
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
    expect(vi.getTimerCount()).toBe(baselineTimers + 1);

    unmount();

    expect(bus.listenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });
});
