import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { SteamSettingsDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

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
