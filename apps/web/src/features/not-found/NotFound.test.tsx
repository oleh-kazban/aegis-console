import { type ReactNode, useEffect } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { shellEnUS } from '../../core/i18n/locales/en-US/shell';
import { shellUkUA } from '../../core/i18n/locales/uk-UA/shell';
import { AuthContext } from '../auth/auth.context';

import { NotFound } from './NotFound';

const mockNavigate = vi.fn();
const mockHistoryBack = vi.fn();
const mockUseCanGoBack = vi.fn(() => true);
const mockLocation = { pathname: '/no/such/page' };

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
  useLocation: () => mockLocation,
  useRouter: () => ({ history: { back: mockHistoryBack } }),
  useCanGoBack: () => mockUseCanGoBack(),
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
    mockHistoryBack.mockClear();
    mockUseCanGoBack.mockReturnValue(true);
    mockLocation.pathname = '/no/such/page';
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

  it('shows the router location path in a "Path" chip with the full path as a tooltip', () => {
    mockLocation.pathname = '/servers/x/unknown';
    renderNotFound(true);
    const code = screen.getByText('/servers/x/unknown');
    expect(code).toHaveAttribute('title', '/servers/x/unknown');
    expect(code.parentElement).toHaveTextContent('Path/servers/x/unknown');
  });

  it('has a "Go back" button next to "Back to dashboard" when the router can go back', () => {
    renderNotFound(true);
    const primary = screen.getByRole('button', { name: 'Back to dashboard' });
    const secondary = screen.getByRole('button', { name: 'Go back' });
    expect(primary.parentElement).toBe(secondary.parentElement);
  });

  it('"Go back" steps back in the router history without navigating', () => {
    renderNotFound(true);
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(mockHistoryBack).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows only "Back to dashboard" when there is no history to go back to', () => {
    mockUseCanGoBack.mockReturnValue(false);
    renderNotFound(true);
    expect(screen.queryByRole('button', { name: 'Go back' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Back to dashboard' })).toBeInTheDocument();
  });

  it('has the new strings in the en-US and uk-UA dictionaries', () => {
    expect(shellEnUS.notFound.goBack).toBe('Go back');
    expect(shellEnUS.notFound.pathLabel).toBe('Path');
    expect(shellUkUA.notFound.goBack).toBe('Назад');
    expect(shellUkUA.notFound.pathLabel).toBe('Шлях');
  });

  it('sets the tab title to "Page not found · Aegis CE"', () => {
    renderNotFound(true);
    expect(document.title).toBe('Page not found · Aegis CE');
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
