import { type Toast, toast } from 'react-hot-toast';

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Notice } from '../notice/Notice';

import { CustomToast } from './CustomToast';
import { showToast } from './toast.utils';
import { Toaster } from './Toaster';

vi.mock('react-hot-toast', async importOriginal => {
  const actual = await importOriginal<typeof import('react-hot-toast')>();
  return {
    ...actual,
    toast: {
      ...actual.toast,
      custom: vi.fn((renderFn, _options) => {
        renderFn?.({
          id: 'mock-toast-id',
          visible: true,
          dismissed: false,
          type: 'custom',
          message: '',
          pauseDuration: 0,
          ariaProps: { role: 'status', 'aria-live': 'polite' },
          createdAt: Date.now(),
        });
        return 'mock-toast-id';
      }),
      dismiss: vi.fn(),
    },
  };
});

describe('CustomToast', () => {
  const dummyToast: Toast = {
    id: 'test-toast-1',
    visible: true,
    dismissed: false,
    type: 'custom',
    message: '',
    pauseDuration: 0,
    ariaProps: { role: 'status', 'aria-live': 'polite' },
    createdAt: Date.now(),
  };

  it('renders title, description, and status role for info/success/warning types', () => {
    const { rerender } = render(
      <CustomToast
        t={dummyToast}
        title="Server Connected"
        description="Connected to BattlEye RCON on port 2302"
        type="success"
      />,
    );

    const toastElement = screen.getByRole('status');
    expect(toastElement).toBeInTheDocument();
    expect(toastElement).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('Server Connected')).toBeInTheDocument();
    expect(screen.getByText('Connected to BattlEye RCON on port 2302')).toBeInTheDocument();

    rerender(<CustomToast t={dummyToast} title="High Memory Usage" type="warning" />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    rerender(<CustomToast t={dummyToast} title="Info Notification" type="info" />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    rerender(<CustomToast t={{ ...dummyToast, visible: false }} title="Hidden Toast" />);
    expect(screen.getByRole('status')).toHaveClass('opacity-0');
  });

  it('renders alert role and assertive aria-live for danger toast', () => {
    render(
      <CustomToast
        t={dummyToast}
        title="Server Crash"
        description="DayZ Server process exited with code 1"
        type="danger"
      />,
    );

    const alertToast = screen.getByRole('alert');
    expect(alertToast).toBeInTheDocument();
    expect(alertToast).toHaveAttribute('aria-live', 'assertive');
  });

  describe('accessibility (R-TOP-5)', () => {
    it.each(['success', 'info', 'warning', 'danger'] as const)(
      'the %s title is not a heading element',
      type => {
        const { container } = render(
          <CustomToast t={dummyToast} title="Plain title" description="d" type={type} />,
        );
        expect(screen.queryByRole('heading')).not.toBeInTheDocument();
        expect(container.querySelector('h1,h2,h3,h4,h5,h6')).toBeNull();
        expect(screen.getByText('Plain title')).toBeInTheDocument();
      },
    );

    it.each([
      ['danger', 'alert', 'assertive'],
      ['success', 'status', 'polite'],
      ['info', 'status', 'polite'],
      ['warning', 'status', 'polite'],
    ] as const)('%s is one %s live region (%s) with no nested live region', (type, role, live) => {
      render(<CustomToast t={dummyToast} title="Once" type={type} />);
      const root = screen.getByRole(role);
      expect(root).toHaveAttribute('aria-live', live);
      expect(root.querySelectorAll('[role="alert"],[role="status"],[aria-live]')).toHaveLength(0);
    });

    it('keeps the close button a target of at least 24px', () => {
      render(<CustomToast t={dummyToast} title="Close me" />);
      const button = screen.getByRole('button', { name: /dismiss notification/i });
      expect(button.className).toMatch(/\b(?:h-6|min-h-6)\b/);
      expect(button.className).toMatch(/\b(?:w-6|min-w-6)\b/);
    });
  });

  it('renders a multi-line description with line breaks preserved (whitespace-pre-line)', () => {
    const text = '6/31 mods installed; 25 failed.\n25 mods: reason — A, B, C and 22 more';
    render(<CustomToast t={dummyToast} title="Partial" description={text} type="warning" />);

    const description = screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === text);
    expect(description).toHaveClass('whitespace-pre-line');
    expect(description.textContent).toContain('\n');
  });

  it('rejects the removed error type (R-BLK-6)', () => {
    // @ts-expect-error danger is the only name for the severe type
    render(<CustomToast t={dummyToast} title="Old name" type="error" />);
    expect(screen.getByText('Old name')).toBeInTheDocument();
  });

  it('uses the info token for the info type, not the primary token (R-BLK-5)', () => {
    render(<CustomToast t={dummyToast} title="Info" type="info" />);
    const root = screen.getByRole('status');
    const tint = root.firstElementChild;
    const icon = tint?.querySelector('svg')?.parentElement;
    const classes = [root, tint, icon].map(el => el?.className ?? '').join(' ');
    expect(classes).toContain('--color-status-info');
    expect(classes).not.toContain('--color-primary');
  });

  it('shares the Notice color classes per severity (R-BLK-5)', () => {
    for (const type of ['success', 'warning', 'danger', 'info'] as const) {
      const { unmount } = render(
        <>
          <CustomToast t={dummyToast} title="Toast" type={type} />
          <Notice variant={type}>Notice</Notice>
        </>,
      );
      const notice = screen.getByText('Notice').closest('[role]') as HTMLElement;
      const toastRoot = screen.getByText('Toast').closest('[role]') as HTMLElement;
      const toastText = `${toastRoot.className} ${toastRoot.firstElementChild?.className}`;
      const tokens = new Set(
        notice.className.match(new RegExp(`--color-status-${type}-(light|border)`, 'g')),
      );
      expect(tokens.size, type).toBeGreaterThan(0);
      for (const token of tokens) expect(toastText, `${type} ${token}`).toContain(token);
      unmount();
    }
  });

  it('dismisses toast when close button is clicked', async () => {
    const user = userEvent.setup();

    render(<CustomToast t={dummyToast} title="Dismissible Toast" />);

    const dismissButton = screen.getByRole('button', { name: /dismiss notification/i });
    await user.click(dismissButton);

    expect(toast.dismiss).toHaveBeenCalledWith('test-toast-1');
  });

  describe('showToast utilities', () => {
    it('dispatches success toast with custom duration and parameters', () => {
      const id = showToast.success('Server Online', 'Started on port 2302', 6000);
      expect(id).toBe('mock-toast-id');
      expect(toast.custom).toHaveBeenCalledWith(expect.any(Function), { duration: 6000 });
    });

    it('dispatches error toast with default duration', () => {
      const id = showToast.error('Server Stopped', 'Process terminated unexpectedly');
      expect(id).toBe('mock-toast-id');
      expect(toast.custom).toHaveBeenCalledWith(expect.any(Function), { duration: Infinity });
    });

    it('dispatches warning toast', () => {
      const id = showToast.warning('High Memory Warning', 'Usage above 90%');
      expect(id).toBe('mock-toast-id');
      expect(toast.custom).toHaveBeenCalledWith(expect.any(Function), { duration: 6000 });
    });

    it('dispatches info toast', () => {
      const id = showToast.info('Mod Update Available');
      expect(id).toBe('mock-toast-id');
      expect(toast.custom).toHaveBeenCalledWith(expect.any(Function), { duration: 4000 });
    });

    it('delegates dismiss to toast.dismiss with and without id', () => {
      showToast.dismiss('toast-to-dismiss');
      expect(toast.dismiss).toHaveBeenCalledWith('toast-to-dismiss');

      showToast.dismiss();
      expect(toast.dismiss).toHaveBeenCalledWith(undefined);
    });
  });

  describe('Toaster component', () => {
    it('mounts cleanly without error', () => {
      const { container } = render(
        <Toaster position="top-right" containerClassName="custom-toaster-root" />,
      );
      expect(container).toBeInTheDocument();
    });
  });
});

describe('CustomToast action', () => {
  const actionToast: Toast = {
    id: 'action-toast',
    visible: true,
    dismissed: false,
    type: 'custom',
    message: '',
    pauseDuration: 0,
    ariaProps: { role: 'status', 'aria-live': 'polite' },
    createdAt: Date.now(),
  };

  it.each(['{Enter}', ' '])(
    'is reached with Tab and activated with "%s", which dismisses the toast',
    async key => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      vi.mocked(toast.dismiss).mockClear();
      render(
        <CustomToast
          t={actionToast}
          title="Invalid path"
          type="danger"
          action={{ label: 'Open settings', onClick }}
        />,
      );

      await user.tab();
      expect(screen.getByRole('button', { name: 'Open settings' })).toHaveFocus();
      await user.keyboard(key);

      expect(onClick).toHaveBeenCalledTimes(1);
      expect(toast.dismiss).toHaveBeenCalledWith('action-toast');
    },
  );

  it('has only the dismiss button without an action', () => {
    render(<CustomToast t={actionToast} title="Invalid path" type="danger" />);

    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('is passed through by the error helper', async () => {
    const onClick = vi.fn();
    render(<Toaster />);
    const { toast: real } =
      await vi.importActual<typeof import('react-hot-toast')>('react-hot-toast');
    vi.mocked(toast.custom).mockImplementationOnce(real.custom);

    act(() => {
      showToast.error('Invalid path', 'Folder missing', undefined, { label: 'Fix it', onClick });
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Fix it' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
