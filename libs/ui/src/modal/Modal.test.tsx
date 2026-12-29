import { StrictMode, useRef, useState } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { showModalFollowingDialogFocusingSteps } from '../confirmation/__fixtures__/dialogFocusingSteps';
import { defaultMessages, UiMessagesProvider } from '../messages';

import { Modal } from './Modal';

// R-MOD-1 to R-MOD-6 (docs-internal/product/overlays-and-modals.md, part A).
// Contract assumed here (the developer follows it):
// - <Modal> renders a native <dialog> and calls showModal() when it mounts (guarded by `!open`).
// - The close button is the first focusable element of the header. The browser's own dialog
//   focusing steps (stubbed by showModalFollowingDialogFocusingSteps) would focus it, so Modal
//   must move focus afterwards (R-MOD-4).
// - The dialog element has tabIndex={-1}, so it can hold focus as the last fallback.
// - Modal remembers document.activeElement when it mounts and focuses it again when it unmounts
//   (the jsdom polyfill does not restore focus on its own).
// - Modal never closes or unmounts itself; the caller does.

describe('Modal', () => {
  const originalShowModal = HTMLDialogElement.prototype.showModal;

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = showModalFollowingDialogFocusingSteps;
  });

  afterEach(() => {
    HTMLDialogElement.prototype.showModal = originalShowModal;
  });

  describe('structure and accessibility (R-MOD-1, R-MOD-5)', () => {
    it('opens a native dialog on mount, labelled by its title heading', () => {
      render(
        <Modal title="Edit mod" onClose={vi.fn()}>
          <p>Body</p>
        </Modal>,
      );

      const dialog = screen.getByRole('dialog', { name: 'Edit mod' });
      expect(dialog.tagName).toBe('DIALOG');
      expect(dialog).toHaveAttribute('open');
      expect(screen.getByRole('heading', { level: 2, name: 'Edit mod' })).toBeInTheDocument();
    });

    it('calls showModal exactly once for the lifetime of the modal', () => {
      const showModal = vi.fn(showModalFollowingDialogFocusingSteps);
      HTMLDialogElement.prototype.showModal = showModal;
      const { rerender } = render(
        <Modal title="Once" onClose={vi.fn()}>
          Body
        </Modal>,
      );
      rerender(
        <Modal title="Once" onClose={vi.fn()}>
          Body changed
        </Modal>,
      );

      expect(showModal).toHaveBeenCalledTimes(1);
    });

    it('describes the dialog with its description', () => {
      render(
        <Modal title="Delete" description="This cannot be undone." onClose={vi.fn()}>
          Body
        </Modal>,
      );

      expect(screen.getByRole('dialog')).toHaveAccessibleDescription('This cannot be undone.');
    });

    it('sets no aria-describedby when there is no description', () => {
      render(
        <Modal title="Plain" onClose={vi.fn()}>
          Body
        </Modal>,
      );

      expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-describedby');
    });

    it('uses the alertdialog role when asked', () => {
      render(
        <Modal title="Sure?" role="alertdialog" onClose={vi.fn()}>
          Body
        </Modal>,
      );

      expect(screen.getByRole('alertdialog', { name: 'Sure?' })).toBeInTheDocument();
    });

    it('renders the icon, the children and the footer', () => {
      render(
        <Modal
          title="Full"
          icon={<svg data-testid="header-icon" />}
          footer={<button type="button">Save</button>}
          onClose={vi.fn()}
        >
          <p>Body text</p>
        </Modal>,
      );

      expect(screen.getByTestId('header-icon')).toBeInTheDocument();
      expect(screen.getByText('Body text')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    });

    it('passes className to the dialog element', () => {
      render(
        <Modal title="Styled" className="custom-panel" onClose={vi.fn()}>
          Body
        </Modal>,
      );

      expect(screen.getByRole('dialog')).toHaveClass('custom-panel');
    });

    it('names the close button from the kit messages', () => {
      expect(defaultMessages.modal.close).toBe('Close dialog');
      render(
        <Modal title="Msg" onClose={vi.fn()}>
          Body
        </Modal>,
      );

      expect(screen.getByRole('button', { name: 'Close dialog' })).toBeInTheDocument();
    });

    it('lets the message provider rename the close button', () => {
      const messages = { modal: { close: 'Dialog schliessen' } };
      render(
        <UiMessagesProvider messages={messages}>
          <Modal title="Msg" onClose={vi.fn()}>
            Body
          </Modal>
        </UiMessagesProvider>,
      );

      expect(screen.getByRole('button', { name: 'Dialog schliessen' })).toBeInTheDocument();
    });
  });

  describe('closing (R-MOD-2)', () => {
    it('calls onClose when the close button is clicked', () => {
      const onClose = vi.fn();
      render(
        <Modal title="Close me" onClose={onClose}>
          Body
        </Modal>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose on Escape and prevents the native close', () => {
      const onClose = vi.fn();
      render(
        <Modal title="Escape" onClose={onClose}>
          Body
        </Modal>,
      );
      const cancelEvent = new Event('cancel', { cancelable: true });

      fireEvent(screen.getByRole('dialog'), cancelEvent);

      expect(cancelEvent.defaultPrevented).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when the backdrop (the dialog element itself) is clicked', () => {
      const onClose = vi.fn();
      render(
        <Modal title="Backdrop" onClose={onClose}>
          Body
        </Modal>,
      );

      fireEvent.click(screen.getByRole('dialog'));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not call onClose when the click lands inside the panel', () => {
      const onClose = vi.fn();
      render(
        <Modal title="Inside" onClose={onClose} footer={<button type="button">Act</button>}>
          <p>Body text</p>
        </Modal>,
      );

      fireEvent.click(screen.getByText('Body text'));
      fireEvent.click(screen.getByRole('heading', { name: 'Inside' }));
      fireEvent.click(screen.getByRole('button', { name: 'Act' }));

      expect(onClose).not.toHaveBeenCalled();
    });

    it('while busy: disables the close button, and Escape and the backdrop do nothing', () => {
      const onClose = vi.fn();
      render(
        <Modal title="Busy" isBusy onClose={onClose}>
          Body
        </Modal>,
      );
      const dialog = screen.getByRole('dialog');
      const cancelEvent = new Event('cancel', { cancelable: true });

      fireEvent(dialog, cancelEvent);
      fireEvent.click(dialog);
      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));

      expect(screen.getByRole('button', { name: 'Close dialog' })).toBeDisabled();
      expect(cancelEvent.defaultPrevented).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
    });

    it('closes again once it is no longer busy', () => {
      const onClose = vi.fn();
      const { rerender } = render(
        <Modal title="Busy then idle" isBusy onClose={onClose}>
          Body
        </Modal>,
      );
      rerender(
        <Modal title="Busy then idle" isBusy={false} onClose={onClose}>
          Body
        </Modal>,
      );

      fireEvent.click(screen.getByRole('dialog'));

      expect(screen.getByRole('button', { name: 'Close dialog' })).toBeEnabled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('never closes or unmounts itself: the caller decides', () => {
      render(
        <Modal title="Refusable" onClose={vi.fn()}>
          Body
        </Modal>,
      );

      fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
      fireEvent.click(screen.getByRole('dialog'));
      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));

      expect(screen.getByRole('dialog')).toHaveAttribute('open');
    });

    it('does not call onClose on mount or unmount, also under StrictMode', () => {
      const onClose = vi.fn();
      const { unmount } = render(
        <StrictMode>
          <Modal title="Strict" onClose={onClose}>
            Body
          </Modal>
        </StrictMode>,
      );

      expect(screen.getByRole('dialog')).toHaveAttribute('open');
      unmount();

      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('native close (Escape close watcher)', () => {
    it('keeps the dialog open and does not call onClose when it is closed natively while busy', () => {
      const showModal = vi.fn(showModalFollowingDialogFocusingSteps);
      HTMLDialogElement.prototype.showModal = showModal;
      const onClose = vi.fn();
      render(
        <Modal title="Busy" isBusy onClose={onClose}>
          Body
        </Modal>,
      );
      expect(showModal).toHaveBeenCalledTimes(1);

      act(() => {
        screen.getByRole<HTMLDialogElement>('dialog').close();
      });

      expect(showModal).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('dialog')).toHaveAttribute('open');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('calls onClose once when it is closed natively while not busy', () => {
      const onClose = vi.fn();
      render(
        <Modal title="Idle" onClose={onClose}>
          Body
        </Modal>,
      );

      act(() => {
        screen.getByRole<HTMLDialogElement>('dialog').close();
      });

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not call onClose when the caller unmounts it', () => {
      const onClose = vi.fn();
      const { unmount } = render(
        <Modal title="Unmount" onClose={onClose}>
          Body
        </Modal>,
      );

      unmount();

      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('stacked modals (R-MOD-6)', () => {
    it('Escape on the top dialog closes only the top one', () => {
      const closeBelow = vi.fn();
      const closeTop = vi.fn();
      render(
        <Modal title="Below" onClose={closeBelow}>
          <Modal title="Top" onClose={closeTop}>
            Top body
          </Modal>
        </Modal>,
      );

      // A real `cancel` event does not bubble.
      fireEvent(
        screen.getByRole('dialog', { name: 'Top' }),
        new Event('cancel', { cancelable: true }),
      );

      expect(closeTop).toHaveBeenCalledTimes(1);
      expect(closeBelow).not.toHaveBeenCalled();
    });

    it('a click on the top dialog backdrop does not close the dialog below', () => {
      const closeBelow = vi.fn();
      const closeTop = vi.fn();
      render(
        <Modal title="Below" onClose={closeBelow}>
          <Modal title="Top" onClose={closeTop}>
            Top body
          </Modal>
        </Modal>,
      );

      fireEvent.click(screen.getByRole('dialog', { name: 'Top' }));

      expect(closeTop).toHaveBeenCalledTimes(1);
      expect(closeBelow).not.toHaveBeenCalled();
    });
  });

  describe('initial focus (R-MOD-4)', () => {
    it('focuses the first form control in the body, not the close button', () => {
      render(
        <Modal title="Form" onClose={vi.fn()}>
          <button type="button">Helper</button>
          <input aria-label="Name" />
          <input aria-label="Other" />
        </Modal>,
      );

      expect(screen.getByLabelText('Name')).toHaveFocus();
    });

    it.each([
      ['select', <select key="s" aria-label="Pick" />],
      ['textarea', <textarea key="t" aria-label="Pick" />],
    ])('treats a %s as a form control', (_kind, control) => {
      render(
        <Modal title="Form" onClose={vi.fn()}>
          <button type="button">Helper</button>
          {control}
        </Modal>,
      );

      expect(screen.getByLabelText('Pick')).toHaveFocus();
    });

    it('skips a disabled form control', () => {
      render(
        <Modal title="Form" onClose={vi.fn()}>
          <input aria-label="Locked" disabled />
          <input aria-label="Open" />
        </Modal>,
      );

      expect(screen.getByLabelText('Open')).toHaveFocus();
    });

    it('without a form control, focuses the first focusable that is not the close button', () => {
      render(
        <Modal title="Actions" onClose={vi.fn()}>
          <button type="button">First action</button>
          <button type="button">Second action</button>
        </Modal>,
      );

      expect(screen.getByRole('button', { name: 'First action' })).toHaveFocus();
    });

    it('finds the first focusable in the footer when the body has none', () => {
      render(
        <Modal title="Footer" onClose={vi.fn()} footer={<button type="button">Done</button>}>
          <p>Only text</p>
        </Modal>,
      );

      expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus();
    });

    it('focuses the dialog itself when nothing else can take focus', () => {
      render(
        <Modal title="Read only" onClose={vi.fn()}>
          <p>Only text</p>
        </Modal>,
      );

      expect(screen.getByRole('dialog')).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Close dialog' })).not.toHaveFocus();
    });

    it('lets initialFocusRef override the default', () => {
      function Harness() {
        const ref = useRef<HTMLButtonElement>(null);
        return (
          <Modal title="Override" initialFocusRef={ref} onClose={vi.fn()}>
            <input aria-label="Name" />
            <button ref={ref} type="button">
              Target
            </button>
          </Modal>
        );
      }
      render(<Harness />);

      expect(screen.getByRole('button', { name: 'Target' })).toHaveFocus();
    });

    it('falls back to the default when initialFocusRef is not attached', () => {
      function Harness() {
        const ref = useRef<HTMLButtonElement>(null);
        return (
          <Modal title="Detached" initialFocusRef={ref} onClose={vi.fn()}>
            <input aria-label="Name" />
          </Modal>
        );
      }
      render(<Harness />);

      expect(screen.getByLabelText('Name')).toHaveFocus();
    });

    it('returns focus to the element that opened the modal when it unmounts', () => {
      function Harness() {
        const [open, setOpen] = useState(false);
        return (
          <>
            <button type="button" onClick={() => setOpen(true)}>
              Open
            </button>
            {open && (
              <Modal title="Opened" onClose={() => setOpen(false)}>
                <input aria-label="Name" />
              </Modal>
            )}
          </>
        );
      }
      render(<Harness />);
      const opener = screen.getByRole('button', { name: 'Open' });
      opener.focus();
      fireEvent.click(opener);
      expect(screen.getByLabelText('Name')).toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    });

    it('returns focus to the opener under StrictMode, where effects run twice', () => {
      function Harness({ open }: { open: boolean }) {
        return (
          <StrictMode>
            <button type="button">Open</button>
            {open && (
              <Modal title="Strict" onClose={vi.fn()}>
                <input aria-label="Name" />
              </Modal>
            )}
          </StrictMode>
        );
      }
      const { rerender } = render(<Harness open={false} />);
      const opener = screen.getByRole('button', { name: 'Open' });
      opener.focus();

      rerender(<Harness open />);
      expect(screen.getByLabelText('Name')).toHaveFocus();
      rerender(<Harness open={false} />);

      expect(opener).toHaveFocus();
    });
  });
});
