import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Compass } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { ErrorPage } from './ErrorPage';

const base = { icon: Compass, label: 'ERROR 404', title: 'Page not found', description: 'Gone.' };

describe('ErrorPage', () => {
  it('renders one h1, the label and the description, and moves focus to the heading', () => {
    render(<ErrorPage {...base} />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'Page not found' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('ERROR 404')).toBeInTheDocument();
    expect(screen.getByText('Gone.')).toBeInTheDocument();
    expect(h1).toHaveFocus();
  });

  it('renders the primary and secondary actions and the hint', () => {
    const primary = vi.fn();
    const secondary = vi.fn();
    render(
      <ErrorPage
        {...base}
        primaryAction={{ label: 'Go home', onClick: primary }}
        secondaryAction={{ label: 'Reload', onClick: secondary }}
        hint="A hint."
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Go home' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(primary).toHaveBeenCalledTimes(1);
    expect(secondary).toHaveBeenCalledTimes(1);
    expect(screen.getByText('A hint.')).toBeInTheDocument();
  });

  it('shows no actions, hint or details when none are given', () => {
    const { container } = render(<ErrorPage {...base} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(container.querySelector('details')).toBeNull();
  });

  it('uses the danger colour for the label when the tone is danger', () => {
    render(<ErrorPage {...base} tone="danger" />);
    expect(screen.getByText('ERROR 404').className).toContain('--color-danger');
  });

  it('renders inside <main> with the background mark in the screen variant only', () => {
    const { rerender } = render(<ErrorPage {...base} variant="screen" />);
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByTestId('background-mark')).toBeInTheDocument();
    rerender(<ErrorPage {...base} />);
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
  });

  it('keeps the one-column body aligned to the left content edge (no horizontal centring)', () => {
    render(<ErrorPage {...base} path="/x" pathLabel="Path" />);
    const section = screen.getByRole('region', { name: 'Page not found' });
    const column = section.firstElementChild as HTMLElement;
    for (const el of [section, column]) {
      expect(el.className).not.toMatch(/justify-center|mx-auto|text-center/);
    }
    expect(screen.getByRole('heading', { level: 1 }).className).not.toContain('text-center');
  });

  describe('path chip', () => {
    it('shows the path with its label in monospace and the full path as a title tooltip', () => {
      const long = '/servers/abc/some/very/long/unknown/address?x=1';
      render(<ErrorPage {...base} path={long} pathLabel="Path" />);
      const code = screen.getByText(long);
      expect(code.tagName).toBe('CODE');
      expect(code).toHaveAttribute('title', long);
      expect(code.className).toContain('font-mono');
      expect(code.className).toContain('truncate');
      expect(code.parentElement).toHaveTextContent(`Path${long}`);
    });

    it('places the chip after the description and before the actions', () => {
      render(
        <ErrorPage
          {...base}
          path="/nope"
          pathLabel="Path"
          primaryAction={{ label: 'Go home', onClick: vi.fn() }}
        />,
      );
      const description = screen.getByText('Gone.');
      const chip = screen.getByText('/nope');
      const button = screen.getByRole('button', { name: 'Go home' });
      expect(description.compareDocumentPosition(chip)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(chip.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('shows the path without a label when no label is given', () => {
      render(<ErrorPage {...base} path="/nope" />);
      expect(screen.getByText('/nope').parentElement).toHaveTextContent(/^\/nope$/);
    });

    it('shows no chip when no path is given', () => {
      const { container } = render(<ErrorPage {...base} pathLabel="Path" />);
      expect(container.querySelector('code')).toBeNull();
      expect(screen.queryByText('Path')).not.toBeInTheDocument();
    });

    it('shows no chip for an empty path', () => {
      const { container } = render(<ErrorPage {...base} path="" pathLabel="Path" />);
      expect(container.querySelector('code')).toBeNull();
      expect(screen.queryByText('Path')).not.toBeInTheDocument();
    });
  });

  describe('technical details', () => {
    it('is closed by default and copies the text', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { clipboard: { writeText } });
      const { container } = render(<ErrorPage {...base} details="boom: stack-free" />);
      expect(container.querySelector('details')).not.toHaveAttribute('open');

      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      expect(writeText).toHaveBeenCalledWith('boom: stack-free');
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Details copied');
    });

    it('reports a copy failure when the clipboard is unavailable (plain HTTP)', async () => {
      Object.assign(navigator, { clipboard: undefined });
      render(<ErrorPage {...base} details="boom" />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('Could not copy the details');
      });
    });

    it('reports a copy failure', async () => {
      Object.assign(navigator, {
        clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      });
      render(<ErrorPage {...base} details="boom" />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('Could not copy the details');
      });
      expect(screen.getByRole('button', { name: 'Could not copy' })).toBeInTheDocument();
    });
  });
});

describe('copy button reset', () => {
  it('returns from "Copied" to "Copy" after two seconds', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    render(<ErrorPage {...base} details="boom" />);

    fireEvent.click(screen.getByText('Technical details'));
    fireEvent.click(screen.getByRole('button', { name: /copy/i }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: /copied/i })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByRole('button', { name: /copied/i })).not.toBeInTheDocument();

    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
