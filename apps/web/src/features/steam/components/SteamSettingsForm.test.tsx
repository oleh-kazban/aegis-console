import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { SteamSettingsDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { steamEnUS } from '../../../core/i18n/locales/en-US/steam';
import { steamUkUA } from '../../../core/i18n/locales/uk-UA/steam';
import { SteamSettingsView } from '../SteamSettingsView';

const settings: SteamSettingsDto = {
  id: 'default',
  steamCmdPath: 'C:\\steamcmd\\steamcmd.exe',
  steamWorkshopPath: 'C:\\DayZServer\\steamapps\\workshop',
  steamMetaPath: 'C:\\DayZServer\\steamapps',
  authMode: 'anonymous',
  steamUsername: null,
  hasPassword: false,
  gameServerAppId: 223350,
  workshopAppId: 221100,
  branch: 'public',
  hasBranchPassword: false,
  hasSteamWebApiKey: false,
  sessionStatus: 'UNAUTHENTICATED',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      steam: {
        getSettings: vi.fn(),
        updateSettings: vi.fn(),
        clearSession: vi.fn(),
        loginSession: vi.fn(),
        respondChallenge: vi.fn(),
        abortChallenge: vi.fn(),
        runDiagnostics: vi.fn(),
      },
    },
  };
});

async function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <SteamSettingsView />
    </QueryClientProvider>,
  );
  await screen.findByText('Steam CMD & Workshop');
}

const saveButton = () => screen.getByRole('button', { name: 'Save Changes' });

async function saveAndExpect(payload: Record<string, unknown>) {
  fireEvent.click(saveButton());
  await waitFor(() =>
    expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(expect.objectContaining(payload)),
  );
}

describe('Steam settings form fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('s');
    vi.spyOn(showToast, 'error').mockReturnValue('e');
    vi.spyOn(showToast, 'info').mockReturnValue('i');
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({ ...settings });
    vi.mocked(apiClient.steam.updateSettings).mockImplementation(async dto => ({
      ...settings,
      ...dto,
      steamUsername: dto.steamUsername ?? null,
      hasBranchPassword: Boolean(dto.branchPassword),
      updatedAt: new Date().toISOString(),
    }));
  });

  it('changes the Game Server App ID, enables Save and sends the new id', async () => {
    await renderForm();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');

    fireEvent.click(screen.getByLabelText('Game Server App ID'));
    fireEvent.click(await screen.findByRole('option', { name: /1042420/ }));

    expect(saveButton()).not.toHaveAttribute('aria-disabled');
    await saveAndExpect({ gameServerAppId: 1042420 });
  });

  it('changes the Workshop App ID, enables Save and sends the new id', async () => {
    await renderForm();
    const input = screen.getByLabelText('Workshop App ID');

    fireEvent.change(input, { target: { value: '555' } });

    expect(input).toHaveValue(555);
    expect(saveButton()).not.toHaveAttribute('aria-disabled');
    await saveAndExpect({ workshopAppId: 555 });
  });

  it('changes the Workshop Staging Path, enables Save and sends the new path', async () => {
    await renderForm();
    const input = screen.getByLabelText('Workshop Staging Path');

    fireEvent.change(input, { target: { value: 'D:\\ws' } });

    expect(input).toHaveValue('D:\\ws');
    expect(saveButton()).not.toHaveAttribute('aria-disabled');
    await saveAndExpect({ steamWorkshopPath: 'D:\\ws' });
  });

  it('changes the SteamCMD Working Folder, enables Save and sends the new path', async () => {
    await renderForm();
    const input = screen.getByLabelText('SteamCMD Working Folder');

    fireEvent.change(input, { target: { value: 'D:\\meta' } });

    expect(input).toHaveValue('D:\\meta');
    expect(saveButton()).not.toHaveAttribute('aria-disabled');
    await saveAndExpect({ steamMetaPath: 'D:\\meta' });
  });

  it('sends a new branch password with the custom branch on and none stored', async () => {
    await renderForm();
    fireEvent.click(screen.getByLabelText(/Custom \/ Pre-release Branch/i));
    const input = await screen.findByLabelText('Branch Password (Optional)');

    fireEvent.change(input, { target: { value: 'beta-secret' } });

    expect(input).toHaveValue('beta-secret');
    expect(saveButton()).not.toHaveAttribute('aria-disabled');
    await saveAndExpect({ branchPassword: 'beta-secret' });
  });
});

describe('Steam settings with unset paths (AC-4 to AC-7, AC-9)', () => {
  const unset: SteamSettingsDto = {
    ...settings,
    steamCmdPath: null,
    steamWorkshopPath: null,
    steamMetaPath: null,
  };
  const REASON = 'Set the SteamCMD path below to clear the session, sign in or run diagnostics.';
  const PATH_LABELS = [
    'SteamCMD Binary Path',
    'Workshop Staging Path',
    'SteamCMD Working Folder',
  ] as const;

  let stored: SteamSettingsDto;

  const renderWith = async (value: SteamSettingsDto) => {
    stored = { ...value };
    await renderForm();
  };

  const tagFor = (label: string) => {
    const input = screen.getByLabelText(label);
    const ids = (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    return ids
      .map(id => document.getElementById(id))
      .find(el => el?.textContent === 'Not configured');
  };

  // Counts only the path badges; the API key section uses the same wording.
  const pathBadgeCount = () => PATH_LABELS.filter(label => tagFor(label) !== undefined).length;

  const sessionButtons = () => [
    screen.getByRole('button', { name: 'Clear Session Tokens' }),
    screen.getByRole('button', { name: 'Run Diagnostics' }),
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('s');
    vi.spyOn(showToast, 'error').mockReturnValue('e');
    vi.spyOn(showToast, 'info').mockReturnValue('i');
    vi.mocked(apiClient.steam.getSettings).mockImplementation(async () => ({ ...stored }));
    vi.mocked(apiClient.steam.updateSettings).mockImplementation(async dto => {
      stored = { ...stored, ...dto, steamUsername: dto.steamUsername ?? null };
      return { ...stored };
    });
  });

  describe('"Not configured" badges (AC-4)', () => {
    it('shows each unset path as an empty input with its example placeholder and a badge', async () => {
      await renderWith(unset);

      for (const label of PATH_LABELS) {
        const input = screen.getByLabelText(label);
        expect(input).toHaveValue('');
        expect(input.getAttribute('placeholder')).toMatch(/^e\.g\. /);
        expect(tagFor(label)).toBeDefined();
      }
      expect(pathBadgeCount()).toBe(3);
    });

    it('shows no badge for a set path', async () => {
      await renderWith({ ...unset, steamWorkshopPath: 'D:\\ws' });

      expect(screen.getByLabelText('Workshop Staging Path')).toHaveValue('D:\\ws');
      expect(tagFor('Workshop Staging Path')).toBeUndefined();
      expect(pathBadgeCount()).toBe(2);
    });

    it('shows no badge when every path is set', async () => {
      await renderWith(settings);

      expect(pathBadgeCount()).toBe(0);
    });

    const HINTS = [
      ['SteamCMD Binary Path', steamEnUS.paths.steamCmdHint],
      ['Workshop Staging Path', steamEnUS.paths.workshopHint],
      ['SteamCMD Working Folder', steamEnUS.paths.metaHint],
    ] as const;

    it('describes each unset path input with the badge, then the hint (TD-WEB-018)', async () => {
      await renderWith(unset);

      for (const [label, hint] of HINTS) {
        expect(screen.getByLabelText(label)).toHaveAccessibleDescription(`Not configured ${hint}`);
      }
    });

    it('describes each set path input with its hint (TD-WEB-018)', async () => {
      await renderWith(settings);

      for (const [label, hint] of HINTS) {
        expect(screen.getByLabelText(label)).toHaveAccessibleDescription(hint);
      }
    });

    it('keeps the badge while the admin types, until the save succeeds (UX-8)', async () => {
      await renderWith(unset);

      fireEvent.change(screen.getByLabelText('Workshop Staging Path'), {
        target: { value: 'D:\\ws' },
      });

      expect(tagFor('Workshop Staging Path')).toBeDefined();
    });

    it('has the uk-UA texts for the new strings (UX-16)', () => {
      expect(steamUkUA.paths.notConfigured).toBe('Не налаштовано');
      expect(steamUkUA.session.steamCmdNotConfigured).toBe(
        'Щоб очистити сеанс, увійти або запустити діагностику, вкажіть шлях до SteamCMD нижче.',
      );
      expect(steamUkUA.diagnostics.notConfigured).toBe('Не налаштовано');
      expect(steamUkUA.diagnostics.notConfiguredMain).toBe('Теку не вказано');
      expect(steamUkUA.diagnostics.notConfiguredHint).toBe(
        'Вкажіть цю теку в картці шляхів сховища та збережіть.',
      );
    });
  });

  describe('saving with unset paths (AC-5, AC-6, AC-7)', () => {
    it('saves another setting with a green toast, sends no path and keeps the badges (AC-5)', async () => {
      await renderWith(unset);

      fireEvent.change(screen.getByLabelText('Workshop App ID'), { target: { value: '555' } });
      fireEvent.click(saveButton());

      await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
      const dto = vi.mocked(apiClient.steam.updateSettings).mock.calls[0]?.[0];
      expect(dto).toMatchObject({ workshopAppId: 555 });
      expect(dto).not.toHaveProperty('steamCmdPath');
      expect(dto).not.toHaveProperty('steamWorkshopPath');
      expect(dto).not.toHaveProperty('steamMetaPath');
      expect(showToast.error).not.toHaveBeenCalled();
      expect(pathBadgeCount()).toBe(3);
    });

    it('stores a typed path, removes its badge and toasts green (AC-6)', async () => {
      await renderWith(unset);

      fireEvent.change(screen.getByLabelText('Workshop Staging Path'), {
        target: { value: ' D:\\ws ' },
      });
      fireEvent.click(saveButton());

      await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
      expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ steamWorkshopPath: 'D:\\ws' }),
      );
      await waitFor(() => expect(tagFor('Workshop Staging Path')).toBeUndefined());
      expect(tagFor('SteamCMD Binary Path')).toBeDefined();
    });

    it('sends null for an emptied path and brings its badge back (AC-7)', async () => {
      await renderWith(settings);

      fireEvent.change(screen.getByLabelText('SteamCMD Working Folder'), {
        target: { value: '' },
      });
      fireEvent.click(saveButton());

      await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
      expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ steamMetaPath: null }),
      );
      await waitFor(() => expect(tagFor('SteamCMD Working Folder')).toBeDefined());
    });
  });

  describe('SteamCMD actions while SteamCMD is unset (AC-9)', () => {
    it('shows one reason line and makes the header actions inert and described by it', async () => {
      await renderWith(unset);

      const reasons = screen.getAllByText(REASON);
      expect(reasons).toHaveLength(1);
      const reasonId = reasons[0]?.id;
      expect(reasonId).toBeTruthy();
      for (const button of sessionButtons()) {
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button.getAttribute('aria-describedby')?.split(' ')).toContain(reasonId);
        expect(button).not.toBeDisabled();
      }
    });

    it('sends nothing when an inert action is clicked or pressed with Enter or Space', async () => {
      const user = userEvent.setup();
      await renderWith(unset);

      for (const button of sessionButtons()) {
        await user.click(button);
        button.focus();
        expect(button).toHaveFocus();
        await user.keyboard('{Enter}');
        await user.keyboard(' ');
      }

      expect(apiClient.steam.clearSession).not.toHaveBeenCalled();
      expect(apiClient.steam.runDiagnostics).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it.each([
      ['AUTHENTICATED', 'Clear Session', 'clearSession'],
      ['UNAUTHENTICATED', 'Authenticate Session', 'loginSession'],
    ] as const)(
      'makes the account banner action inert while the session is %s',
      async (sessionStatus, name, endpoint) => {
        await renderWith({
          ...unset,
          authMode: 'account',
          steamUsername: 'op',
          hasPassword: true,
          sessionStatus,
        });

        const button = screen.getByRole('button', { name });
        const reasonId = screen.getByText(REASON).id;
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button.getAttribute('aria-describedby')?.split(' ')).toContain(reasonId);

        fireEvent.click(button);

        expect(apiClient.steam[endpoint]).not.toHaveBeenCalled();
      },
    );

    it('keeps Save Changes active for other changes (UX-12)', async () => {
      await renderWith(unset);

      fireEvent.change(screen.getByLabelText('Workshop App ID'), { target: { value: '555' } });

      expect(saveButton()).not.toHaveAttribute('aria-disabled');
      await saveAndExpect({ workshopAppId: 555 });
    });

    it('shows no reason line and active actions when SteamCMD is set', async () => {
      vi.mocked(apiClient.steam.clearSession).mockResolvedValue({ success: true, message: 'ok' });
      await renderWith({ ...unset, steamCmdPath: 'C:\\steamcmd\\steamcmd.exe' });

      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
      for (const button of sessionButtons()) {
        expect(button).not.toHaveAttribute('aria-disabled');
        expect(button).not.toHaveAttribute('aria-describedby');
      }
      fireEvent.click(sessionButtons()[0] as HTMLElement);
      await waitFor(() => expect(apiClient.steam.clearSession).toHaveBeenCalledTimes(1));
    });

    it('activates the actions and drops the reason line after the SteamCMD path is saved (UX-14)', async () => {
      await renderWith(unset);

      fireEvent.change(screen.getByLabelText('SteamCMD Binary Path'), {
        target: { value: 'C:\\steamcmd\\steamcmd.exe' },
      });
      fireEvent.click(saveButton());

      await waitFor(() => expect(screen.queryByText(REASON)).not.toBeInTheDocument());
      for (const button of sessionButtons()) {
        expect(button).not.toHaveAttribute('aria-disabled');
      }
      expect(pathBadgeCount()).toBe(2);
    });
  });

  it('shows no password strength bar on any Steam secret field (AC-4)', async () => {
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...settings,
      authMode: 'account',
      branch: 'experimental',
    });
    await renderForm();
    // Steam password, beta branch password, Web API key.
    const secrets = document.querySelectorAll('input[type="password"]');
    expect(secrets).toHaveLength(3);

    secrets.forEach(input => fireEvent.change(input, { target: { value: 'abc' } }));

    expect(screen.queryByText('Password Strength')).not.toBeInTheDocument();
  });
});
