import { StrictMode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UiMessagesProvider } from '../messages';

import { showModalFollowingDialogFocusingSteps } from './__fixtures__/dialogFocusingSteps';
import { Confirmation } from './Confirmation';

const UK_CONFIRMATION = { confirmation: { cancel: 'Скасувати', confirm: 'Підтвердити' } };

describe('Confirmation', () => {
  const originalShowModal = HTMLDialogElement.prototype.showModal;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    HTMLDialogElement.prototype.showModal = showModalFollowingDialogFocusingSteps;
  });

  afterEach(() => {
    HTMLDialogElement.prototype.showModal = originalShowModal;
    vi.useRealTimers();
  });

  it('opens with focus on the Cancel button', () => {
    render(<Confirmation title="Force stop server?" onCancel={vi.fn()} onConfirm={vi.fn()} />);

    expect(screen.getByRole('button', { name: /^cancel$/i })).toHaveFocus();
  });

  it('opens a danger confirmation with a lockout timer with focus on the Cancel button', () => {
    render(
      <Confirmation
        title="Wipe Server Persistence"
        variant="danger"
        timerValue={3}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /confirm \(3s\)/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^cancel$/i })).toHaveFocus();
  });

  it('keeps focus on the Cancel button when the lockout timer expires', () => {
    render(
      <Confirmation
        title="Wipe Server Persistence"
        variant="danger"
        timerValue={1}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByRole('button', { name: /^confirm$/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^cancel$/i })).toHaveFocus();
  });

  it('opens with focus on a custom-labelled Cancel button', () => {
    render(
      <Confirmation
        title="Sign out everywhere?"
        cancelLabel="Keep sessions"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /^keep sessions$/i })).toHaveFocus();
  });

  it('pressing Enter right after opening cancels instead of confirming', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const handleCancel = vi.fn();
    const handleConfirm = vi.fn();

    render(
      <Confirmation title="Force stop server?" onCancel={handleCancel} onConfirm={handleConfirm} />,
    );

    await user.keyboard('{Enter}');

    expect(handleCancel).toHaveBeenCalledTimes(1);
    expect(handleConfirm).toHaveBeenCalledTimes(0);
  });

  it('renders confirmation dialog with title, description, and action buttons', () => {
    const handleCancel = vi.fn();
    const handleConfirm = vi.fn();

    render(
      <Confirmation
        title="Wipe Server Persistence"
        description="This action will delete all player saves and world storage."
        variant="danger"
        onCancel={handleCancel}
        onConfirm={handleConfirm}
      />,
    );

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /wipe server persistence/i })).toBeInTheDocument();
    expect(screen.getByText(/this action will delete all player saves/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /confirm/i })).toBeInTheDocument();
  });

  it('renders warning and primary variant icons', () => {
    const { rerender } = render(
      <Confirmation
        title="Restart Server"
        variant="warning"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    rerender(
      <Confirmation title="Info Action" variant="primary" onCancel={vi.fn()} onConfirm={vi.fn()} />,
    );
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('handles lockout countdown timer before enabling confirm button', () => {
    render(
      <Confirmation
        title="Dangerous Action"
        timerValue={3}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    const confirmButton = screen.getByRole('button', { name: /confirm \(3s\)/i });
    expect(confirmButton).toBeDisabled();

    // Advance 1 second
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('button', { name: /confirm \(2s\)/i })).toBeDisabled();

    // Advance remaining 2 seconds
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    const readyButton = screen.getByRole('button', { name: /^confirm$/i });
    expect(readyButton).not.toBeDisabled();
  });

  it('invokes onConfirm when confirm button is clicked and leaves the dialog open', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const handleConfirm = vi.fn();
    const handleCancel = vi.fn();

    render(
      <Confirmation title="Confirm Operation" onCancel={handleCancel} onConfirm={handleConfirm} />,
    );

    await user.click(screen.getByRole('button', { name: /confirm/i }));

    expect(handleConfirm).toHaveBeenCalledTimes(1);
    expect(handleCancel).not.toHaveBeenCalled();
    // The caller closes the dialog when its action succeeds (R-MOD-9).
    expect(screen.getByRole('alertdialog')).toHaveAttribute('open');
  });

  it('shows the spinner on the confirm button while the caller reports loading, then closes when the caller unmounts it', () => {
    vi.useRealTimers();
    const handleConfirm = vi.fn();
    const props = { title: 'Applying', onCancel: vi.fn(), onConfirm: handleConfirm };
    const { rerender } = render(<Confirmation {...props} />);

    fireEvent.click(screen.getByRole('button', { name: /^confirm$/i }));
    rerender(<Confirmation {...props} isLoading />);

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^confirm$/i })).toHaveAttribute('aria-busy', 'true');

    rerender(<></>);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('does not call onConfirm again while loading', () => {
    vi.useRealTimers();
    const handleConfirm = vi.fn();

    render(
      <Confirmation title="Applying" isLoading onCancel={vi.fn()} onConfirm={handleConfirm} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^confirm$/i }));

    expect(handleConfirm).not.toHaveBeenCalled();
  });

  it('invokes onCancel on Escape and keeps the native dialog from closing itself', () => {
    vi.useRealTimers();
    const handleCancel = vi.fn();

    render(<Confirmation title="Escape" onCancel={handleCancel} onConfirm={vi.fn()} />);
    const cancelEvent = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('alertdialog'), cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(handleCancel).toHaveBeenCalledTimes(1);
  });

  it('invokes onCancel when cancel button is clicked', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const handleCancel = vi.fn();

    render(
      <Confirmation title="Dismissible Operation" onCancel={handleCancel} onConfirm={vi.fn()} />,
    );

    await user.click(screen.getByRole('button', { name: /cancel/i }));
    expect(handleCancel).toHaveBeenCalledTimes(1);
  });

  it('invokes onCancel when close button is clicked', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const handleCancel = vi.fn();

    render(
      <Confirmation title="Dismissible Operation" onCancel={handleCancel} onConfirm={vi.fn()} />,
    );

    await user.click(screen.getByRole('button', { name: /close dialog/i }));
    expect(handleCancel).toHaveBeenCalledTimes(1);
  });

  it('locks close, cancel, Escape and backdrop when isLoading is true', () => {
    const handleCancel = vi.fn();
    const handleConfirm = vi.fn();

    render(
      <Confirmation
        title="Applying patch..."
        isLoading
        onCancel={handleCancel}
        onConfirm={handleConfirm}
      />,
    );

    const dialog = screen.getByRole('alertdialog');
    const cancelButton = screen.getByRole('button', { name: /cancel/i });
    const closeButton = screen.getByRole('button', { name: /close dialog/i });

    expect(cancelButton).toBeDisabled();
    expect(closeButton).toBeDisabled();
    expect(screen.getByRole('button', { name: /^confirm$/i })).toHaveAttribute('aria-busy', 'true');

    const cancelEvent = new Event('cancel', { cancelable: true });
    fireEvent(dialog, cancelEvent);
    fireEvent.click(dialog);
    fireEvent.click(cancelButton);
    fireEvent.click(closeButton);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(handleCancel).not.toHaveBeenCalled();
    expect(handleConfirm).not.toHaveBeenCalled();
  });

  it('dismisses dialog when clicking backdrop', () => {
    vi.useRealTimers();
    const handleCancel = vi.fn();

    render(<Confirmation title="Backdrop Click" onCancel={handleCancel} onConfirm={vi.fn()} />);

    const dialog = screen.getByRole('alertdialog');
    // Simulate click on dialog itself (backdrop target)
    fireEvent.click(dialog);
    expect(handleCancel).toHaveBeenCalledTimes(1);
  });

  it('safely handles React StrictMode / repeated mount and unmount without triggering onCancel', () => {
    vi.useRealTimers();
    const handleCancel = vi.fn();
    const handleConfirm = vi.fn();

    const { unmount } = render(
      <StrictMode>
        <Confirmation
          title="StrictMode Lifecycle Test"
          description="Ensuring clean lifecycle under StrictMode"
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        />
      </StrictMode>,
    );

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(handleCancel).not.toHaveBeenCalled();
    expect(handleConfirm).not.toHaveBeenCalled();

    unmount();
    expect(handleCancel).not.toHaveBeenCalled();
  });

  // R-LNG-6 (docs-internal/product/translations.md): kit text comes from the dictionary; a prop still wins.
  it('takes the button labels from the messages provider when no prop is passed', () => {
    render(
      <UiMessagesProvider messages={UK_CONFIRMATION}>
        <Confirmation title="Stop?" onCancel={vi.fn()} onConfirm={vi.fn()} />
      </UiMessagesProvider>,
    );

    expect(screen.getByRole('button', { name: 'Скасувати' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Підтвердити' })).toBeInTheDocument();
  });

  it('shows the lockout countdown from the messages provider', () => {
    render(
      <UiMessagesProvider
        messages={{
          confirmation: {
            countdown: ({ label, seconds }: { label: string; seconds: number }) =>
              `${label} (${seconds} с)`,
          },
        }}
      >
        <Confirmation
          title="Stop?"
          confirmLabel="Зупинити"
          timerValue={5}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />
      </UiMessagesProvider>,
    );

    expect(screen.getByRole('button', { name: 'Зупинити (5 с)' })).toBeDisabled();
  });

  it('keeps the label props over the messages provider', () => {
    render(
      <UiMessagesProvider messages={UK_CONFIRMATION}>
        <Confirmation
          title="Stop?"
          cancelLabel="Keep running"
          confirmLabel="Stop now"
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />
      </UiMessagesProvider>,
    );

    expect(screen.getByRole('button', { name: 'Keep running' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop now' })).toBeInTheDocument();
  });
});
