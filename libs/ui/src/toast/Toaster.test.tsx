import { toast } from 'react-hot-toast';

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Modal } from '../modal';

import { showToast } from './toast.utils';
import { Toaster } from './Toaster';

describe('Toaster in the overlay host (R-TOP-1, R-TOP-2, R-TOP-4)', () => {
  afterEach(() => {
    act(() => {
      toast.remove();
    });
    vi.useRealTimers();
  });

  const raise = () => {
    act(() => {
      showToast.error('Disk full');
    });
    return screen.getByRole('alert');
  };

  it('renders a toast in document.body, outside any dialog, when no modal is open', () => {
    render(<Toaster />);
    const alert = raise();
    expect(alert.closest('dialog')).toBeNull();
    expect(document.body).toContainElement(alert);
  });

  it('renders a toast raised while a Modal is open inside that dialog', () => {
    render(
      <>
        <Modal title="Busy" onClose={vi.fn()} />
        <Toaster />
      </>,
    );
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    raise();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Disk full');
  });

  it('dismisses a toast inside a Modal when its close button is clicked', () => {
    vi.useFakeTimers();
    render(
      <>
        <Modal title="Busy" onClose={vi.fn()} />
        <Toaster />
      </>,
    );
    raise();
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    fireEvent.click(within(dialog).getByRole('button', { name: /dismiss notification/i }));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByText('Disk full')).not.toBeInTheDocument();
  });

  it('moves the toaster into a Modal that opens after the toast and back to body when it closes', () => {
    const { rerender } = render(<Toaster />);
    raise();
    expect(screen.getByRole('alert').closest('dialog')).toBeNull();

    rerender(
      <>
        <Modal title="Late" onClose={vi.fn()} />
        <Toaster />
      </>,
    );
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Disk full');

    rerender(<Toaster />);
    expect(screen.getByRole('alert').closest('dialog')).toBeNull();
    expect(document.body).toContainElement(screen.getByRole('alert'));
  });

  it('announces a danger toast once: one live region in the toaster', () => {
    render(<Toaster />);
    raise();
    const toastRoot = screen.getByRole('alert');
    expect(toastRoot.querySelectorAll('[role="alert"],[role="status"],[aria-live]')).toHaveLength(
      0,
    );
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it('does not use the library default z-index of 9999 on the container', () => {
    render(<Toaster />);
    const alert = raise();
    for (let el: HTMLElement | null = alert; el; el = el.parentElement) {
      expect(el.style.zIndex).not.toBe('9999');
    }
  });
});

describe('Toaster', () => {
  it('renders toaster container without error', () => {
    const { container } = render(<Toaster position="top-right" />);
    expect(container).toBeInTheDocument();
  });

  it('renders dispatched toasts through react-hot-toast with custom container classes', async () => {
    render(<Toaster position="top-right" containerClassName="custom-toaster-root" />);

    act(() => {
      toast('Notification message', { id: 'msg-1' });
    });

    const notification = await screen.findByText('Notification message');
    expect(notification).toBeInTheDocument();
  });
});
