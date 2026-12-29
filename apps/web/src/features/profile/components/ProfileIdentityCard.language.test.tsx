import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { UserProfileDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { i18n, readStoredLanguage } from '@aegis/web/core/i18n';

import * as authModule from '../../auth';
import { useProfileQuery } from '../api/profile.queries';

import { ProfileIdentityCard } from './ProfileIdentityCard';

// R-LNG-3, R-LNG-5 (docs-internal/product/translations.md): the language control in Personal Settings.
// Runs the real update mutation; only the HTTP call is mocked.

vi.mock('@aegis/ui', async () => {
  const actual = await vi.importActual<typeof import('@aegis/ui')>('@aegis/ui');
  return {
    ...actual,
    showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  };
});

const WAIT = { timeout: 1000 };

const PROFILE: UserProfileDto = {
  id: 'user-admin-1',
  username: 'admin',
  displayName: 'Commander Kovac',
  email: 'kovac@dayz.local',
  role: 'admin',
  timezone: 'Europe/Berlin',
  timeFormat: '24h',
  createdAt: '2026-11-01T12:00:00.000Z',
};

const withLocale = (locale: 'en-US' | 'uk-UA' | null) => ({ ...PROFILE, locale }) as UserProfileDto;

function renderCard(profile: UserProfileDto) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfileIdentityCard profile={profile} />
    </QueryClientProvider>,
  );
}

/** Wires the card to the profile query the way ProfileView does, so a save updates its props. */
function ProfileQueryHarness() {
  const { data: profile, isLoading } = useProfileQuery();
  return (
    <ProfileIdentityCard key={profile?.id ?? 'loading'} profile={profile} isLoading={isLoading} />
  );
}

function renderThroughProfileQuery() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfileQueryHarness />
    </QueryClientProvider>,
  );
}

const languageSelect = () => screen.getByRole('combobox', { name: 'Interface language' });

function chooseLanguage(name: string) {
  fireEvent.click(languageSelect());
  fireEvent.click(screen.getByRole('option', { name }));
}

function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));
}

describe('ProfileIdentityCard interface language (R-LNG-3)', () => {
  beforeEach(() => {
    vi.spyOn(authModule, 'useAuth').mockReturnValue({
      user: null,
      isAuthenticated: true,
      login: vi.fn(),
      logout: vi.fn(),
      adoptSession: vi.fn(),
      updateUser: vi.fn(),
    });
  });

  // Unmount before switching back, and restore the mocks last, so a mounted card never
  // re-renders with the real hooks.
  afterEach(async () => {
    cleanup();
    await act(async () => {
      await i18n.changeLanguage('en-US');
    });
    document.documentElement.lang = '';
    vi.restoreAllMocks();
  });

  it('labels the control "Interface language" and shows the profile language', () => {
    renderCard(withLocale('uk-UA'));

    expect(languageSelect()).toHaveTextContent('Українська');
  });

  it('shows the language in use when the profile has no language', () => {
    renderCard(withLocale(null));

    expect(languageSelect()).toHaveTextContent('English');
  });

  it('lists each language by its own name', () => {
    renderCard(withLocale(null));

    fireEvent.click(languageSelect());

    expect(screen.getAllByRole('option').map(option => option.textContent?.trim())).toEqual([
      'English',
      'Українська',
    ]);
  });

  it('enables Save when only the language changes', () => {
    renderCard(withLocale('en-US'));
    const saveButton = screen.getByRole('button', { name: 'Save Preferences' });
    expect(saveButton).toHaveAttribute('aria-disabled', 'true');

    chooseLanguage('Українська');

    expect(saveButton).not.toHaveAttribute('aria-disabled');
  });

  it('sends the chosen language with the profile update', async () => {
    const update = vi.spyOn(apiClient.profile, 'update').mockResolvedValue(withLocale('uk-UA'));
    renderCard(withLocale('en-US'));

    chooseLanguage('Українська');
    save();

    await waitFor(() => expect(update).toHaveBeenCalled(), WAIT);
    expect(update.mock.calls[0]?.[0]).toMatchObject({ locale: 'uk-UA' });
  });

  it('switches the language without reload and shows the success toast after saving', async () => {
    vi.spyOn(apiClient.profile, 'update').mockResolvedValue(withLocale('uk-UA'));
    renderCard(withLocale('en-US'));

    chooseLanguage('Українська');
    save();

    await waitFor(() => expect(i18n.language).toBe('uk-UA'), WAIT);
    expect(readStoredLanguage()).toBe('uk-UA');
    expect(document.documentElement.lang).toBe('uk-UA');
    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('disables Save again after the language is saved (CR-5)', async () => {
    vi.spyOn(apiClient.profile, 'get').mockResolvedValue(withLocale('en-US'));
    vi.spyOn(apiClient.profile, 'update').mockResolvedValue(withLocale('uk-UA'));
    renderThroughProfileQuery();
    await waitFor(() => expect(languageSelect()).not.toBeDisabled(), WAIT);

    chooseLanguage('Українська');
    save();

    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1), WAIT);
    await waitFor(
      () =>
        // The saved language is now active, so the names come from the current dictionary.
        expect(
          screen.getByRole('button', { name: i18n.t('profile.identity.save') }),
        ).toHaveAttribute('aria-disabled', 'true'),
      WAIT,
    );
    expect(
      screen.getByRole('combobox', { name: i18n.t('profile.identity.languageLabel') }),
    ).toHaveTextContent('Українська');
  });

  it('leaves the language out of the update when the profile has none and another field changes (Q-1)', async () => {
    const update = vi.spyOn(apiClient.profile, 'update').mockResolvedValue(withLocale(null));
    renderCard(withLocale(null));

    fireEvent.change(screen.getByLabelText('Display Name (Callsign)'), {
      target: { value: 'Major Kovac' },
    });
    save();

    await waitFor(() => expect(update).toHaveBeenCalled(), WAIT);
    expect(update.mock.calls[0]?.[0]).toMatchObject({ displayName: 'Major Kovac' });
    expect(update.mock.calls[0]?.[0]?.locale).toBeUndefined();
  });

  it('leaves the language out when the profile has none and only the time format changes (Q-1)', async () => {
    const update = vi.spyOn(apiClient.profile, 'update').mockResolvedValue(withLocale(null));
    renderCard(withLocale(null));

    fireEvent.click(screen.getByRole('switch'));
    save();

    await waitFor(() => expect(update).toHaveBeenCalled(), WAIT);
    expect(update.mock.calls[0]?.[0]).toMatchObject({ timeFormat: '12h' });
    expect(update.mock.calls[0]?.[0]?.locale).toBeUndefined();
  });

  it('sends the language when the profile has none and the operator picks one (Q-1)', async () => {
    const update = vi.spyOn(apiClient.profile, 'update').mockResolvedValue(withLocale('uk-UA'));
    renderCard(withLocale(null));

    chooseLanguage('Українська');
    save();

    await waitFor(() => expect(update).toHaveBeenCalled(), WAIT);
    expect(update.mock.calls[0]?.[0]).toMatchObject({ locale: 'uk-UA' });
  });

  it('keeps the old language and shows the error toast when saving fails', async () => {
    vi.spyOn(apiClient.profile, 'update').mockRejectedValue(
      new ApiError('Internal error', 500, { statusCode: 500, error: 'Internal Server Error' }),
    );
    renderCard(withLocale('en-US'));

    chooseLanguage('Українська');
    save();

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1), WAIT);
    expect(i18n.language).toBe('en-US');
    expect(readStoredLanguage()).toBeNull();
    expect(document.documentElement.lang).not.toBe('uk-UA');
    expect(showToast.success).not.toHaveBeenCalled();
  });
});
