import { type ReactNode, useEffect } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthContext } from '../auth/auth.context';

import { NotFound } from './NotFound';

const mockNavigate = vi.fn();

vi.mock('../../core/server/useActiveServer', () => ({
  useActiveServer: () => ({ activeServer: null, isLoading: false }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  // Both redirect styles end up here, so the test does not care which one is used.
  Navigate: (props: { to: string }) => {
    useEffect(() => {
      mockNavigate(props);
    }, [props]);
    return null;
  },
  useNavigate: () => mockNavigate,
}));

const baseAuth = {
  user: { id: 'u1', username: 'admin', email: 'a@b.c', role: 'admin' as const },
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  adoptSession: vi.fn(),
};

const renderNotFound = (signedIn: boolean) =>
  render(
    <AuthContext.Provider
      value={signedIn ? baseAuth : { ...baseAuth, user: null, isAuthenticated: false }}
    >
      <NotFound />
    </AuthContext.Provider>,
  );

describe('NotFound', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    document.title = 'Original';
  });

  it('shows one "Page not found" h1 to a signed-in user', () => {
    renderNotFound(true);
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Page not found');
  });

  it('shows the error label, an explanation and the hint', () => {
    renderNotFound(true);
    expect(screen.getByText('ERROR 404')).toBeInTheDocument();
    expect(
      screen.getByText('The page you are looking for does not exist or has been moved.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('If you entered the address manually, check it and try again.'),
    ).toBeInTheDocument();
  });

  it('has a "Back to dashboard" button that goes to /dashboard', () => {
    renderNotFound(true);
    fireEvent.click(screen.getByRole('button', { name: 'Back to dashboard' }));
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/dashboard' }));
  });

  it('sets the tab title to "Page not found · Aegis"', () => {
    renderNotFound(true);
    expect(document.title).toBe('Page not found · Aegis');
  });

  it('sends a signed-out user to /sign-in', () => {
    renderNotFound(false);
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/sign-in' }));
  });

  it('does not show the page to a signed-out user', () => {
    renderNotFound(false);
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument();
  });
});
