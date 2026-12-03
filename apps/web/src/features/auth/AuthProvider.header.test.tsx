import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { useNotificationStore } from '@aegis/web/core';
import { useFaqStore } from '@aegis/web/features/faq';
import { ThemeProvider } from '@aegis/web/features/theme';

import { Header } from '../../components/layout/Header';
import {
  loadNotifications,
  saveNotifications,
} from '../../core/notifications/notification.storage';

import { useAuth } from './auth.context';
import { authStorage } from './auth.storage';
import type { AuthUser } from './auth.types';
import { AuthProvider } from './AuthProvider';

vi.mock('@aegis/web/core', async () => {
  const actual = await vi.importActual<typeof import('@aegis/web/core')>('@aegis/web/core');
  return {
    ...actual,
    useActiveServer: () => ({ activeServer: null, isLoading: false }),
  };
});

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useLocation: () => ({ pathname: '/dashboard' }),
  useMatches: () => [],
}));

const userA: AuthUser = { id: 'usr-a', username: 'alpha', email: 'a@dayz.local', role: 'admin' };
const userB: AuthUser = { id: 'usr-b', username: 'bravo', email: 'b@dayz.local', role: 'admin' };

const entry = (id: string, title: string) => ({
  id,
  title,
  severity: 'danger' as const,
  read: false,
  timestamp: new Date('2026-12-01T10:00:00.000Z'),
});

const idsOf = () => useNotificationStore.getState().notifications.map(item => item.id);

describe('AuthProvider with the bell history', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    authStorage.clear();
    apiClient.client.setToken(null);
    useNotificationStore.getState().reset();
    useFaqStore.setState({ isOpen: false, activeTab: 'faq', searchQuery: '' });
  });

  it('shows the saved history and the unacknowledged greeting with Open FAQ after a reload', async () => {
    authStorage.set(userA, true, { accessToken: 'jwt', refreshToken: 'refresh-jwt' });
    saveNotifications(userA.id, [entry('server.stop.failed:s1', 'Scheduled stop failed')]);
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <ThemeProvider>
            <Header />
          </ThemeProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Notifications \(2 unread\)/i }));
    expect(screen.getByText('Scheduled stop failed')).toBeInTheDocument();
    expect(screen.getByText(/Welcome to Aegis Console/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Open FAQ/i }));
    expect(useFaqStore.getState().isOpen).toBe(true);
  });

  describe('signing in as a second user without a reload', () => {
    function Consumer() {
      const { login } = useAuth();
      const signIn = (name: string) => login({ usernameOrEmail: name, password: 'x' });
      return (
        <>
          <button type="button" onClick={() => void signIn('alpha')}>
            Sign in A
          </button>
          <button
            type="button"
            onClick={() =>
              void signIn('bravo').then(() =>
                useNotificationStore
                  .getState()
                  .addNotification({ id: 'b-new', title: 'B write', severity: 'danger' }),
              )
            }
          >
            Sign in B and write
          </button>
        </>
      );
    }

    beforeEach(() => {
      vi.spyOn(apiClient.auth, 'login').mockImplementation(({ usernameOrEmail }) => {
        const { id, username, email, role } = usernameOrEmail === 'alpha' ? userA : userB;
        return Promise.resolve({
          accessToken: `${id}-jwt`,
          refreshToken: `${id}-refresh`,
          expiresIn: 900,
          user: { id, username, email, role },
        });
      });
    });

    async function signInAThenB() {
      render(
        <AuthProvider>
          <Consumer />
        </AuthProvider>,
      );
      await act(async () => {
        screen.getByRole('button', { name: 'Sign in A' }).click();
      });
      act(() => {
        useNotificationStore
          .getState()
          .addNotification({ id: 'a-entry', title: 'A entry', severity: 'danger' });
      });
      expect(loadNotifications(userA.id).map(item => item.id)).toEqual(['a-entry']);
      await act(async () => {
        screen.getByRole('button', { name: 'Sign in B and write' }).click();
      });
    }

    it('saves a bell write made right after the login only under the new user', async () => {
      await signInAThenB();

      expect(loadNotifications(userB.id).map(item => item.id)).toContain('b-new');
      expect(loadNotifications(userA.id).map(item => item.id)).toEqual(['a-entry']);
    });

    it('holds no entry of the previous user in memory after the new user signs in', async () => {
      await signInAThenB();

      expect(idsOf()).not.toContain('a-entry');
    });
  });

  describe('hydrate with entries already in memory', () => {
    it('keeps an entry added before hydrate, next to the saved history, and saves it', () => {
      saveNotifications(userA.id, [entry('saved-1', 'Saved')]);
      useNotificationStore
        .getState()
        .addNotification({ id: 'early', title: 'Early', severity: 'danger' });

      useNotificationStore.getState().hydrate(userA.id);

      expect(idsOf()).toEqual(expect.arrayContaining(['early', 'saved-1']));
      expect(loadNotifications(userA.id).map(item => item.id)).toEqual(
        expect.arrayContaining(['early', 'saved-1']),
      );
    });
  });
});
