import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RootErrorFallback, RootLoader, RouteErrorFallback } from './RootFallback';

describe('RootFallback Components', () => {
  afterEach(() => {
    document.title = '';
  });

  it('renders RootLoader with accessible testid and animation', () => {
    render(<RootLoader />);
    expect(screen.getByTestId('root-loader')).toBeInTheDocument();
  });

  it('shows the crash page with "Try again" and "Reload console" and handles retry', () => {
    const handleReset = vi.fn();

    render(
      <RootErrorFallback error={new Error('Database connection timeout')} reset={handleReset} />,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.getByText('ERROR')).toBeInTheDocument();
    expect(
      screen.getByText('The console hit an unexpected problem. Try again, or reload the console.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('If the problem continues, contact your administrator.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload console' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(handleReset).toHaveBeenCalledTimes(1);
  });

  it('shows no path chip on the crash page', () => {
    const { container } = render(<RootErrorFallback error={new Error('boom')} reset={vi.fn()} />);
    expect(container.querySelector('code')).toBeNull();
    expect(screen.queryByText('Path')).not.toBeInTheDocument();
  });

  it('keeps the raw error text in a closed "Technical details" section', () => {
    const { container } = render(
      <RootErrorFallback error={new Error('Database connection timeout')} reset={vi.fn()} />,
    );

    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute('open');
    expect(screen.getByText('Technical details')).toBeInTheDocument();
    const text = screen.getByLabelText('Technical details text').textContent ?? '';
    expect(text).toContain('Error: Database connection timeout');
    expect(text).toContain('Route: ');
    expect(text).not.toContain('    at '); // no stack
  });

  it('makes "Reload console" the only action when a retry is not possible', () => {
    const reloadMock = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload: reloadMock, pathname: '/mods' },
    });

    render(<RootErrorFallback error="Fatal runtime boot failure" />);

    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(
      screen.getByText('The console hit an unexpected problem. Reload the console to continue.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Technical details text').textContent).toContain(
      'Fatal runtime boot failure',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reload console' }));
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it('uses a default text when the error is undefined or null', () => {
    render(<RootErrorFallback error={null as never} />);
    expect(screen.getByLabelText('Technical details text').textContent).toContain(
      'An unexpected routing error occurred.',
    );
  });

  it('keeps the app shell content area for a route crash (inline variant)', () => {
    const { container } = render(<RouteErrorFallback error={new Error('x')} reset={vi.fn()} />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(container.querySelector('footer')).not.toBeNull();
    expect(screen.queryByTestId('background-mark')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong' }),
    ).toBeInTheDocument();
  });

  it('sets the tab title and restores it on unmount', () => {
    document.title = 'Before';
    const { unmount } = render(<RootErrorFallback error={new Error('x')} />);
    expect(document.title).toBe('Something went wrong · Aegis');
    unmount();
    expect(document.title).toBe('Before');
  });
});
