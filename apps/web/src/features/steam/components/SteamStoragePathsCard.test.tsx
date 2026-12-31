import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { SteamCmdHealthDto, SteamSettingsDto } from '@aegis/api-contracts';

import type { SteamSettingsFormState } from '../hooks/useSteamSettingsForm';

import { SteamStoragePathsCard } from './SteamStoragePathsCard';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
);
vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: toast,
}));

const GIB = 1024 ** 3;

const SETTINGS: SteamSettingsDto = {
  id: 'default',
  steamCmdPath: 'C:\\steamcmd\\steamcmd.exe',
  steamWorkshopPath: 'C:\\workshop',
  steamMetaPath: 'C:\\meta',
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

const HEALTH: SteamCmdHealthDto = {
  status: 'ready',
  configuredPath: 'C:\\steamcmd\\steamcmd.exe',
  resolvedPath: 'C:\\steamcmd\\steamcmd.exe',
  workshopPathConfigured: true,
  reason: null,
  checkedAt: '2026-12-20T10:00:00.000Z',
};

const setField = vi.fn();

function makeForm(): SteamSettingsFormState {
  return {
    values: {
      steamCmdPath: SETTINGS.steamCmdPath ?? '',
      steamWorkshopPath: SETTINGS.steamWorkshopPath ?? '',
      steamMetaPath: SETTINGS.steamMetaPath ?? '',
    },
    fieldErrors: {},
    setField,
  } as unknown as SteamSettingsFormState;
}

function renderCard(
  settings: SteamSettingsDto = SETTINGS,
  { steamCmdVersion, typedPath }: { steamCmdVersion?: string; typedPath?: string } = {},
) {
  const form = makeForm();
  if (typedPath !== undefined) form.values.steamCmdPath = typedPath;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <SteamStoragePathsCard settings={settings} form={form} steamCmdVersion={steamCmdVersion} />
    </QueryClientProvider>,
  );
  return { invalidate };
}

describe('SteamStoragePathsCard', () => {
  beforeEach(() => {
    vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue(HEALTH);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('SteamCMD version in the status tag', () => {
    it('shows the version diagnostics reported for the saved path', async () => {
      renderCard(SETTINGS, { steamCmdVersion: '1730000000' });

      expect(await screen.findByText('Found · 1730000000')).toBeInTheDocument();
    });

    it('shows no version for a typed, unsaved path', async () => {
      renderCard(SETTINGS, { steamCmdVersion: '1730000000', typedPath: 'D:\\other' });

      expect(await screen.findByText('Found')).toBeInTheDocument();
      expect(screen.queryByText(/1730000000/)).not.toBeInTheDocument();
    });

    it('shows the health status, not the version, when SteamCMD is not ready', async () => {
      vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue({ ...HEALTH, status: 'not_found' });
      renderCard(SETTINGS, { steamCmdVersion: '1730000000' });

      expect(await screen.findByText('Not found')).toBeInTheDocument();
      expect(screen.queryByText(/1730000000/)).not.toBeInTheDocument();
    });

    it('compares an unset saved path with an empty field', async () => {
      renderCard({ ...SETTINGS, steamCmdPath: null }, { steamCmdVersion: '1', typedPath: '' });

      expect(await screen.findByText('Found · 1')).toBeInTheDocument();
    });
  });

  describe('SteamCMD status tag', () => {
    it.each([
      ['ready', 'Found'],
      ['not_configured', 'Not configured'],
      ['not_found', 'Not found'],
      ['not_executable', 'Not executable'],
    ] as const)('shows the %s health status', async (status, label) => {
      vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue({ ...HEALTH, status });

      renderCard();

      await waitFor(() => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
    });
  });

  describe('configured state', () => {
    it('shows a Not configured tag for each path that has no saved value', async () => {
      renderCard({ ...SETTINGS, steamWorkshopPath: null, steamMetaPath: null });
      await screen.findByText('Found');

      expect(screen.getAllByText('Not configured')).toHaveLength(2);
    });

    it('shows no Not configured tag when every path is saved', async () => {
      renderCard();
      await screen.findByText('Found');

      expect(screen.queryByText('Not configured')).not.toBeInTheDocument();
    });

    it('writes typed path changes to the form', async () => {
      const user = userEvent.setup();
      renderCard();

      await user.type(screen.getByLabelText('Workshop Staging Path'), 'X');

      expect(setField).toHaveBeenCalledWith('steamWorkshopPath', 'C:\\workshopX');
    });
  });

  describe('workshop capacity', () => {
    it('explains when the capacity is unknown', () => {
      renderCard();

      expect(
        screen.getByText('Volume capacity unknown until path is created and verified'),
      ).toBeInTheDocument();
    });

    it('treats a zero total as unknown', () => {
      renderCard({ ...SETTINGS, storageStats: { workshop: { totalBytes: 0, freeBytes: 0 } } });

      expect(
        screen.getByText('Volume capacity unknown until path is created and verified'),
      ).toBeInTheDocument();
    });

    it('shows free and total space with the used share', () => {
      renderCard({
        ...SETTINGS,
        storageStats: { workshop: { totalBytes: 100 * GIB, freeBytes: 30 * GIB } },
      });

      expect(screen.getByText('30.0 GB free of 100.0 GB')).toBeInTheDocument();
      expect(
        screen.getByRole('progressbar', { name: 'Workshop storage partition capacity' }),
      ).toHaveAttribute('aria-valuenow', '70');
    });
  });

  describe('detect', () => {
    it('lists the candidates and fills the path when one is picked', async () => {
      const user = userEvent.setup();
      vi.spyOn(apiClient.steam, 'detectSteamCmd').mockResolvedValue({
        candidates: [
          { path: 'C:\\a\\steamcmd.exe', source: 'path', executable: true },
          { path: 'D:\\b\\steamcmd.exe', source: 'steam_library', executable: false },
        ],
      });
      renderCard();

      await user.click(screen.getByRole('button', { name: 'Detect SteamCMD' }));
      expect(await screen.findByText(/Detected 2 SteamCMD installation/)).toBeInTheDocument();
      expect(screen.getByText('System PATH')).toBeInTheDocument();
      expect(screen.getByText('Steam Library')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /D:\\b\\steamcmd\.exe/ }));

      expect(setField).toHaveBeenCalledWith('steamCmdPath', 'D:\\b\\steamcmd.exe');
      expect(screen.queryByText(/Detected 2 SteamCMD/)).not.toBeInTheDocument();
    });

    it('tells the operator when nothing was found', async () => {
      const user = userEvent.setup();
      vi.spyOn(apiClient.steam, 'detectSteamCmd').mockResolvedValue({ candidates: [] });
      renderCard();

      await user.click(screen.getByRole('button', { name: 'Detect SteamCMD' }));

      await waitFor(() => expect(toast.info).toHaveBeenCalled());
      expect(toast.info.mock.calls[0][0]).toBe('No SteamCMD Found');
      expect(toast.info.mock.calls[0][1]).toContain('No existing SteamCMD binary was found');
      expect(screen.queryByText(/Detected/)).not.toBeInTheDocument();
    });

    it('raises an error toast when detection fails', async () => {
      const user = userEvent.setup();
      vi.spyOn(apiClient.steam, 'detectSteamCmd').mockRejectedValue(new ApiError('boom', 500));
      renderCard();

      await user.click(screen.getByRole('button', { name: 'Detect SteamCMD' }));

      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(toast.error.mock.calls[0][0]).toBe('Failed to Detect SteamCMD');
    });
  });

  describe('install', () => {
    const openConfirm = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('button', { name: 'Install SteamCMD' }));
      expect(screen.getByText('Install SteamCMD Automatically?')).toBeInTheDocument();
    };

    it('does not call the API until the install is confirmed', async () => {
      const user = userEvent.setup();
      const install = vi.spyOn(apiClient.steam, 'installSteamCmd');
      renderCard();

      await openConfirm(user);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(install).not.toHaveBeenCalled();
      expect(screen.queryByText('Install SteamCMD Automatically?')).not.toBeInTheDocument();
    });

    it('installs, fills the path, refreshes settings and shows a green toast', async () => {
      const user = userEvent.setup();
      vi.spyOn(apiClient.steam, 'installSteamCmd').mockResolvedValue({
        installedPath: 'C:\\managed\\steamcmd.exe',
      } as never);
      const { invalidate } = renderCard();

      await openConfirm(user);
      await user.click(screen.getByRole('button', { name: 'Download & Install' }));

      await waitFor(() =>
        expect(setField).toHaveBeenCalledWith('steamCmdPath', 'C:\\managed\\steamcmd.exe'),
      );
      expect(toast.success).toHaveBeenCalledWith(
        'SteamCMD Installed',
        'SteamCMD was installed and configured at C:\\managed\\steamcmd.exe.',
      );
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['steam-settings'] });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['steam-health'] });
      expect(screen.queryByText('Install SteamCMD Automatically?')).not.toBeInTheDocument();
    });

    it('closes the dialog and raises an error toast when the install fails', async () => {
      const user = userEvent.setup();
      vi.spyOn(apiClient.steam, 'installSteamCmd').mockRejectedValue(new ApiError('boom', 500));
      renderCard();

      await openConfirm(user);
      await user.click(screen.getByRole('button', { name: 'Download & Install' }));

      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(toast.error.mock.calls[0][0]).toBe('Failed to Install SteamCMD');
      expect(screen.queryByText('Install SteamCMD Automatically?')).not.toBeInTheDocument();
      expect(setField).not.toHaveBeenCalled();
    });
  });
});
