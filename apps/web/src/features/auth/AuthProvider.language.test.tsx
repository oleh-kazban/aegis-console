import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { UserProfileDto } from '@aegis/api-contracts';
import { applyLanguage, i18n, readStoredLanguage } from '@aegis/web/core/i18n';

import { useAuth } from './auth.context';
import { authStorage } from './auth.storage';
import { AuthProvider } from './AuthProvider';

// R-LNG-4 (docs-internal/product/translations.md): sign-in applies the profile language; sign-out keeps
// the browser copy. Assumed: the provider loads the profile through apiClient.profile.get.

const WAIT = { timeout: 1000 };

const PROFILE: UserProfileDto = {
  id: 'usr-lang',
  username: 'operator',
  role: 'admin',
  timezone: 'UTC',
  timeFormat: '24h',
  createdAt: '2026-11-01T12:00:00.000Z',
};

const withLocale = (locale: 'en-US' | 'uk-UA' | null) => ({ ...PROFILE, locale }) as UserProfileDto;

function Consumer() {
  const { isAuthenticated, login, logout } = useAuth();
  return (
    <div>
      <span data-testid="status">{isAuthenticated ? 'in' : 'out'}</span>
      <button
        type="button"
        onClick={() => void login({ usernameOrEmail: 'operator', password: 'Secret-Pass-1!' })}
      >
        Log In
      </button>
      <button type="button" onClick={() => void logout()}>
        Log Out
      </button>
    </div>
  );
}

function renderProvider(children: ReactNode = <Consumer />) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>,
  );
}

async function signIn() {
  await act(async () => {
    screen.getByRole('button', { name: 'Log In' }).click();
  });
}

describe('AuthProvider language (R-LNG-4)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    authStorage.clear();
    apiClient.client.setToken(null);
    vi.spyOn(apiClient.auth, 'logout').mockResolvedValue(undefined);
    vi.spyOn(apiClient.auth, 'login').mockResolvedValue({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresIn: 900,
      user: { id: PROFILE.id, username: PROFILE.username, role: 'admin' },
    });
  });

  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en-US');
    });
    document.documentElement.lang = '';
  });

  it('applies the profile language after sign-in', async () => {
    vi.spyOn(apiClient.profile, 'get').mockResolvedValue(withLocale('uk-UA'));
    renderProvider();

    await signIn();

    await waitFor(() => expect(i18n.language).toBe('uk-UA'), WAIT);
    expect(readStoredLanguage()).toBe('uk-UA');
    expect(document.documentElement.lang).toBe('uk-UA');
  });

  it('applies the profile language of a restored session', async () => {
    authStorage.set(
      { id: PROFILE.id, username: PROFILE.username, role: 'admin', email: '' },
      false,
      {
        accessToken: 'stored',
      },
    );
    vi.spyOn(apiClient.profile, 'get').mockResolvedValue(withLocale('uk-UA'));

    renderProvider();

    await waitFor(() => expect(i18n.language).toBe('uk-UA'), WAIT);
  });

  it('keeps the language in use when the profile has no language', async () => {
    const get = vi.spyOn(apiClient.profile, 'get').mockResolvedValue(withLocale(null));
    renderProvider();

    await signIn();

    await waitFor(() => expect(get).toHaveBeenCalled(), WAIT);
    expect(i18n.language).toBe('en-US');
    expect(readStoredLanguage()).toBeNull();
  });

  it('keeps the language in use when the profile cannot be loaded', async () => {
    const get = vi.spyOn(apiClient.profile, 'get').mockRejectedValue(new Error('offline'));
    renderProvider();

    await signIn();

    await waitFor(() => expect(get).toHaveBeenCalled(), WAIT);
    expect(i18n.language).toBe('en-US');
    expect(screen.getByTestId('status')).toHaveTextContent('in');
  });

  it('keeps the browser copy and the language on sign-out', async () => {
    vi.spyOn(apiClient.profile, 'get').mockResolvedValue(withLocale('uk-UA'));
    renderProvider();
    await signIn();
    await waitFor(() => expect(i18n.language).toBe('uk-UA'), WAIT);

    await act(async () => {
      screen.getByRole('button', { name: 'Log Out' }).click();
    });

    expect(screen.getByTestId('status')).toHaveTextContent('out');
    expect(readStoredLanguage()).toBe('uk-UA');
    expect(i18n.language).toBe('uk-UA');
  });

  it('ignores a profile that arrives after sign-out (CR-4)', async () => {
    let resolveProfile: ((profile: UserProfileDto) => void) | undefined;
    const get = vi.spyOn(apiClient.profile, 'get').mockReturnValue(
      new Promise<UserProfileDto>(resolve => {
        resolveProfile = resolve;
      }),
    );
    renderProvider();
    await signIn();
    await waitFor(() => expect(get).toHaveBeenCalled(), WAIT);

    await act(async () => {
      screen.getByRole('button', { name: 'Log Out' }).click();
    });
    await act(async () => {
      resolveProfile?.(withLocale('uk-UA'));
    });

    expect(screen.getByTestId('status')).toHaveTextContent('out');
    expect(i18n.language).toBe('en-US');
    expect(readStoredLanguage()).toBeNull();
  });

  it('does not load the profile for a setup session (CR-6)', async () => {
    const get = vi.spyOn(apiClient.profile, 'get').mockResolvedValue(withLocale('uk-UA'));
    vi.spyOn(apiClient.auth, 'login').mockResolvedValue({
      accessToken: 'setup-access',
      refreshToken: 'setup-refresh',
      expiresIn: 900,
      user: { id: 'setup', username: 'setup', role: 'setup' },
    });
    renderProvider();

    await signIn();

    expect(screen.getByTestId('status')).toHaveTextContent('in');
    expect(get).not.toHaveBeenCalled();
    expect(i18n.language).toBe('en-US');
  });

  it('keeps a language saved before sign-in when signing out', async () => {
    vi.spyOn(apiClient.profile, 'get').mockResolvedValue(withLocale(null));
    await act(async () => {
      await applyLanguage('uk-UA');
    });
    renderProvider();
    await signIn();

    await act(async () => {
      screen.getByRole('button', { name: 'Log Out' }).click();
    });

    expect(readStoredLanguage()).toBe('uk-UA');
  });
});
