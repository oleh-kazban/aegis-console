import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { SteamDiagnosticsResultDto, SteamSettingsDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { useNotificationStore } from '../../core/notifications/notification.store';

import {
  type Bus,
  challenge,
  createBus,
  guardWrapper,
} from './hooks/__fixtures__/steam-guard-harness';
import { SteamSettingsView } from './SteamSettingsView';

const mockDefaultSettings: SteamSettingsDto = {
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
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const mockDiagnosticsResult: SteamDiagnosticsResultDto = {
  success: true,
  steamCmdValid: true,
  steamCmdVersion: '1730000000',
  workshopPathWritable: true,
  workshopFreeBytes: 150000000000,
  metaPathWritable: true,
  metaFreeBytes: 80000000000,
  connectionSuccess: true,
  latencyMs: 88,
  logs: ['[INFO] Probe test log entry'],
  timestamp: new Date().toISOString(),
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
        getHealth: vi.fn(),
      },
    },
  };
});

let bus: Bus = createBus();

function renderSteamView(client: QueryClient) {
  const Wrapper = guardWrapper(bus, client);
  return render(
    <Wrapper>
      <SteamSettingsView />
    </Wrapper>,
  );
}

// jsdom does not turn the Escape key into the native `cancel` event, so fire it on the dialog.
const pressEscape = (dialog: HTMLElement = screen.getByRole('dialog')) =>
  fireEvent(dialog, new Event('cancel', { cancelable: true }));

describe('SteamSettingsView (REQ-01, REQ-02, REQ-03, REQ-04, REQ-07)', () => {
  let queryClient: QueryClient;

  const renderView = () => renderSteamView(queryClient);

  beforeEach(() => {
    vi.clearAllMocks();
    bus = createBus();
    vi.spyOn(showToast, 'success').mockReturnValue('toast-success-id');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-error-id');
    vi.spyOn(showToast, 'info').mockReturnValue('toast-info-id');

    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });

    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({ ...mockDefaultSettings });
    vi.mocked(apiClient.steam.updateSettings).mockImplementation(async dto => ({
      ...mockDefaultSettings,
      ...dto,
      hasPassword: Boolean(dto.steamPassword ?? mockDefaultSettings.hasPassword),
      hasSteamWebApiKey:
        dto.steamWebApiKey === null
          ? false
          : Boolean(dto.steamWebApiKey ?? mockDefaultSettings.hasSteamWebApiKey),
      updatedAt: new Date().toISOString(),
    }));
    vi.mocked(apiClient.steam.clearSession).mockResolvedValue({
      success: true,
      message: 'Cleared',
    });
    vi.mocked(apiClient.steam.loginSession).mockResolvedValue({
      success: true,
      message: 'Initiated',
    });
    vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({ ...mockDiagnosticsResult });
  });

  it('renders loading state initially then displays the 3 configuration cards', async () => {
    renderView();

    expect(screen.getByText('Loading Steam configuration...')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Steam CMD & Workshop')).toBeInTheDocument();
    });

    // 3 Cards
    expect(screen.getByText('Steam Authentication & Credential Vault')).toBeInTheDocument();
    expect(screen.getByText('Filesystem & Workshop Storage Paths')).toBeInTheDocument();
    expect(screen.getByText('DayZ Steam App IDs & Branch Targets')).toBeInTheDocument();

    // 20GB Warning Threshold tag is removed (REQ-13)
    expect(screen.queryByText('20GB Free Warning Threshold')).not.toBeInTheDocument();
    // Default fallback when storageStats is absent
    expect(
      screen.getByText('Volume capacity unknown until path is created and verified'),
    ).toBeInTheDocument();
  });

  it('toggles between anonymous and account authentication modes', async () => {
    renderView();

    await waitFor(() => {
      expect(screen.getByText('Steam CMD & Workshop')).toBeInTheDocument();
    });

    // In anonymous mode, username and password input are not visible
    expect(screen.queryByLabelText('Steam Username')).not.toBeInTheDocument();

    // Select dedicated account mode via custom Select combobox
    const modeSelect = screen.getByLabelText('Authentication Mode');
    fireEvent.click(modeSelect);

    const accountOption = await screen.findByRole('option', {
      name: /Dedicated Steam Account/i,
    });
    fireEvent.click(accountOption);

    // Reveals username input and password section
    expect(await screen.findByLabelText('Steam Username')).toBeInTheDocument();
    expect(screen.getByText('Account Password Vault')).toBeInTheDocument();
  });

  it('displays password masked bullets and allows revealing password change input', async () => {
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      authMode: 'account',
      steamUsername: 'dayz_admin',
      hasPassword: true,
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByText('Password Stored & Encrypted')).toBeInTheDocument();
    });

    expect(screen.getByText('••••••••••••••••')).toBeInTheDocument();
    expect(screen.queryByLabelText('Steam Account Password')).not.toBeInTheDocument();

    // Click "Change Password"
    fireEvent.click(screen.getByRole('button', { name: 'Change Password' }));

    expect(screen.getByLabelText('Steam Account Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep Existing Password' })).toBeInTheDocument();

    // Cancel changing password
    fireEvent.click(screen.getByRole('button', { name: 'Keep Existing Password' }));
    expect(screen.getByText('Password Stored & Encrypted')).toBeInTheDocument();
  });

  it('keeps Save Changes inert until a real change; opening an empty password change does not count (DSM-00137)', async () => {
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      authMode: 'account',
      steamUsername: 'dayz_operator',
      hasPassword: true,
    });
    renderView();

    const saveBtn = await screen.findByRole('button', { name: 'Save Changes' });
    expect(saveBtn).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(saveBtn);
    expect(apiClient.steam.updateSettings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Change Password' }));
    expect(saveBtn).toHaveAttribute('aria-disabled', 'true');

    fireEvent.change(screen.getByLabelText('Steam Account Password'), {
      target: { value: 'NewSecret123' },
    });
    expect(saveBtn).not.toHaveAttribute('aria-disabled');

    fireEvent.change(screen.getByLabelText('Steam Account Password'), { target: { value: '' } });
    expect(saveBtn).toHaveAttribute('aria-disabled', 'true');
  });

  it('highlights and focuses the rejected SteamCMD path with no error toast; editing hides it', async () => {
    const message = "SteamCMD path does not exist: 'C:\\missing\\steamcmd.exe'";
    vi.mocked(apiClient.steam.updateSettings).mockRejectedValueOnce(
      new ApiError(message, 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'INVALID_STEAMCMD_PATH',
        message,
        fieldErrors: { steamCmdPath: { code: 'INVALID_STEAMCMD_PATH', message } },
      }),
    );
    renderView();

    const pathInput = await screen.findByLabelText('SteamCMD Binary Path');
    fireEvent.change(pathInput, { target: { value: 'C:\\missing\\steamcmd.exe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(showToast.error).not.toHaveBeenCalled();
    expect(pathInput).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(pathInput).toHaveFocus());

    fireEvent.change(pathInput, {
      target: { value: 'D:\\SteamLibrary\\steamapps\\common\\SteamCMD' },
    });
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it('submits updated settings when clicking Save Changes with custom branch enabled', async () => {
    renderView();

    await waitFor(() => {
      expect(screen.getByText('Steam CMD & Workshop')).toBeInTheDocument();
    });

    // Branch input is initially hidden behind the toggle
    expect(screen.queryByLabelText('Branch')).not.toBeInTheDocument();

    // Enable custom branch toggle
    const branchToggle = screen.getByLabelText(/Custom \/ Pre-release Branch/i);
    fireEvent.click(branchToggle);

    // Branch input becomes visible
    const branchInput = await screen.findByLabelText('Branch');
    fireEvent.change(branchInput, { target: { value: 'experimental' } });

    // Click Save Changes
    const saveButton = screen.getByRole('button', { name: 'Save Changes' });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          branch: 'experimental',
          authMode: 'anonymous',
        }),
      );
    });

    expect(showToast.success).toHaveBeenCalled();
  });

  it('reverts branch to public when custom branch toggle is turned off (REQ-09)', async () => {
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      branch: 'experimental',
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByLabelText('Branch')).toHaveValue('experimental');
    });

    // Toggle custom branch OFF
    const branchToggle = screen.getByLabelText(/Custom \/ Pre-release Branch/i);
    fireEvent.click(branchToggle);

    // Branch input should disappear
    expect(screen.queryByLabelText('Branch')).not.toBeInTheDocument();

    // Click Save Changes
    const saveButton = screen.getByRole('button', { name: 'Save Changes' });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          branch: 'public',
        }),
      );
    });

    expect(showToast.success).toHaveBeenCalled();
  });

  it('submits newly entered password for dedicated Steam account when hasPassword is false', async () => {
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      authMode: 'account',
      steamUsername: 'dayz_operator',
      hasPassword: false,
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByText('Account Password Vault')).toBeInTheDocument();
    });

    // Verify "No Password Stored" tag is rendered
    expect(screen.getByText('No Password Stored')).toBeInTheDocument();

    // Directly fill password input
    const passwordInput = screen.getByLabelText('Steam Account Password');
    fireEvent.change(passwordInput, { target: { value: 'SuperSecret123!' } });

    // Save
    const saveButton = screen.getByRole('button', { name: 'Save Changes' });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          authMode: 'account',
          steamUsername: 'dayz_operator',
          steamPassword: 'SuperSecret123!',
        }),
      );
    });

    expect(showToast.success).toHaveBeenCalled();
  });

  it('triggers clear session mutation when clicking Clear Session Tokens', async () => {
    renderView();

    await waitFor(() => {
      expect(screen.getByText('Clear Session Tokens')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear Session Tokens' }));

    await waitFor(() => {
      expect(apiClient.steam.clearSession).toHaveBeenCalled();
    });

    expect(showToast.success).toHaveBeenCalled();
  });

  it('shows "unknown" free space in the diagnostics when the server could not measure it', async () => {
    vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({
      ...mockDiagnosticsResult,
      workshopFreeBytes: null,
      metaFreeBytes: null,
    });

    renderView();
    await waitFor(() => {
      expect(screen.getByText('Run Diagnostics')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Run Diagnostics' }));

    await waitFor(() => {
      expect(screen.getAllByText('Unknown')).toHaveLength(2);
    });
    expect(screen.getByText('Free space unknown')).toBeInTheDocument();
  });

  it.each([
    ['working folder', { steamMetaPath: null }, 'Metadata Storage', 'Workshop Storage'],
    ['Workshop folder', { steamWorkshopPath: null }, 'Workshop Storage', 'Metadata Storage'],
  ] as const)(
    'shows an unset %s as not configured in the diagnostics modal (AC-10)',
    async (_n, unset, unsetCard, setCard) => {
      vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
        ...mockDefaultSettings,
        ...unset,
      });
      const metaUnset = 'steamMetaPath' in unset;
      vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({
        ...mockDiagnosticsResult,
        ...(metaUnset
          ? { metaPathWritable: false, metaFreeBytes: null }
          : { workshopPathWritable: false, workshopFreeBytes: null }),
      });

      renderView();
      fireEvent.click(await screen.findByRole('button', { name: 'Run Diagnostics' }));
      const dialog = await screen.findByRole('dialog');
      await within(dialog).findByText('No folder set');

      const cardOf = (title: string) =>
        within(dialog).getByText(title).closest('div[class*="rounded"]') as HTMLElement;
      const unsetEl = cardOf(unsetCard);
      expect(within(unsetEl).getByText('Not configured')).toBeInTheDocument();
      expect(within(unsetEl).getByText('No folder set')).toBeInTheDocument();
      expect(
        within(unsetEl).getByText('Set this folder in the storage paths card and save.'),
      ).toBeInTheDocument();
      expect(within(unsetEl).queryByText('Locked')).not.toBeInTheDocument();
      expect(within(cardOf(setCard)).queryByText('Not configured')).not.toBeInTheDocument();
      expect(within(dialog).getAllByText('No folder set')).toHaveLength(1);
    },
  );

  it('shows a configured but unwritable folder as Locked, not as not configured (AC-10)', async () => {
    vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({
      ...mockDiagnosticsResult,
      metaPathWritable: false,
    });

    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Run Diagnostics' }));
    const dialog = await screen.findByRole('dialog');

    expect(await within(dialog).findByText('Locked')).toBeInTheDocument();
    expect(within(dialog).queryByText('Not configured')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('No folder set')).not.toBeInTheDocument();
  });

  it('provides immediate onMutate diagnostics feedback opening modal in loading state and dispatching toast (REQ-10)', async () => {
    let resolveDiagPromise!: (value: SteamDiagnosticsResultDto) => void;
    const diagPromise = new Promise<SteamDiagnosticsResultDto>(resolve => {
      resolveDiagPromise = resolve;
    });

    vi.mocked(apiClient.steam.runDiagnostics).mockReturnValue(diagPromise);

    renderView();

    await waitFor(() => {
      expect(screen.getByText('Run Diagnostics')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Run Diagnostics' }));

    // Assert immediate onMutate feedback before promise resolution
    expect(showToast.info).toHaveBeenCalledWith(
      'Diagnostics Initiated',
      'Validating SteamCMD binary, storage volumes, and probing Valve network latency...',
      undefined,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Running SteamCMD diagnostic probe...')).toBeInTheDocument();

    // Resolve the probe promise
    resolveDiagPromise(mockDiagnosticsResult);

    await waitFor(() => {
      expect(screen.getByText('Diagnostics Passed')).toBeInTheDocument();
      expect(screen.getByText('[INFO] Probe test log entry')).toBeInTheDocument();
    });

    expect(showToast.success).toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('fires error toast with "Diagnostics Issues Detected" and no success toast when diagnostics fails (REQ-10 Refinement)', async () => {
    vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({
      ...mockDiagnosticsResult,
      success: false,
      connectionSuccess: false,
      logs: ['[ERROR] Network probe failed'],
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByText('Run Diagnostics')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Run Diagnostics' }));

    await waitFor(() => {
      expect(screen.getByText('Issues Detected')).toBeInTheDocument();
    });

    expect(showToast.error).toHaveBeenCalledWith(
      'Diagnostics Issues Detected',
      'Diagnostics completed with issues. Review individual checks and execution logs below.',
      undefined,
    );
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('raises the red toast when the settings save fails with a 500 and no field errors', async () => {
    vi.mocked(apiClient.steam.updateSettings).mockRejectedValueOnce(
      new ApiError('Boom', 500, {
        statusCode: 500,
        error: 'Internal Server Error',
        errorCode: 'INTERNAL_ERROR',
        message: 'Boom',
      }),
    );
    renderView();

    const pathInput = await screen.findByLabelText('SteamCMD Binary Path');
    fireEvent.change(pathInput, { target: { value: 'C:\\other\\steamcmd.exe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
  });

  it('keeps the info toasts out of the notification bell (R-NTF-5)', async () => {
    useNotificationStore.setState({ notifications: [] });
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      authMode: 'account',
      steamUsername: 'dayz_operator',
      hasPassword: true,
      sessionStatus: 'UNAUTHENTICATED',
    });
    renderView();

    fireEvent.click(await screen.findByRole('button', { name: 'Authenticate Session' }));
    await waitFor(() => expect(showToast.info).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Run Diagnostics' }));
    await waitFor(() => expect(showToast.info).toHaveBeenCalledTimes(2));

    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('triggers login session mutation when clicking Authenticate Session button (REQ-08)', async () => {
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      authMode: 'account',
      steamUsername: 'dayz_operator',
      hasPassword: true,
      sessionStatus: 'UNAUTHENTICATED',
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Authenticate Session' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Authenticate Session' }));

    await waitFor(() => {
      expect(apiClient.steam.loginSession).toHaveBeenCalled();
    });

    expect(showToast.info).toHaveBeenCalled();
  });

  it('renders Clear Session button when authenticated and invokes clearSession (REQ-08)', async () => {
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      authMode: 'account',
      steamUsername: 'dayz_operator',
      hasPassword: true,
      sessionStatus: 'AUTHENTICATED',
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Clear Session' })).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'Authenticate Session' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear Session' }));

    await waitFor(() => {
      expect(apiClient.steam.clearSession).toHaveBeenCalled();
    });

    expect(showToast.success).toHaveBeenCalled();
  });

  describe('Dynamic Workshop Storage Capacity Progress Bar (REQ-13)', () => {
    it('renders healthy storage progress bar (>20GB free) with success styling and free space label', async () => {
      vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
        ...mockDefaultSettings,
        storageStats: {
          workshop: {
            totalBytes: 100 * 1024 ** 3,
            freeBytes: 50 * 1024 ** 3,
          },
        },
      });

      renderView();

      await waitFor(() => {
        expect(screen.getByText('50.0 GB free of 100.0 GB')).toBeInTheDocument();
      });

      const progressBar = screen.getByRole('progressbar', {
        name: 'Workshop storage partition capacity',
      });
      expect(progressBar).toBeInTheDocument();
      expect(progressBar).toHaveAttribute('aria-valuenow', '50');

      const innerBar = progressBar.querySelector('div');
      expect(innerBar).toHaveClass('bg-[var(--color-status-success)]');
    });

    it('renders warning storage progress bar (10-20GB free) with warning styling', async () => {
      vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
        ...mockDefaultSettings,
        storageStats: {
          workshop: {
            totalBytes: 100 * 1024 ** 3,
            freeBytes: 15 * 1024 ** 3,
          },
        },
      });

      renderView();

      await waitFor(() => {
        expect(screen.getByText('15.0 GB free of 100.0 GB')).toBeInTheDocument();
      });

      const progressBar = screen.getByRole('progressbar', {
        name: 'Workshop storage partition capacity',
      });
      expect(progressBar).toBeInTheDocument();
      expect(progressBar).toHaveAttribute('aria-valuenow', '85');

      const innerBar = progressBar.querySelector('div');
      expect(innerBar).toHaveClass('bg-[var(--color-status-warning)]');
    });

    it('renders danger storage progress bar (<10GB free) with danger styling', async () => {
      vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
        ...mockDefaultSettings,
        storageStats: {
          workshop: {
            totalBytes: 100 * 1024 ** 3,
            freeBytes: 5 * 1024 ** 3,
          },
        },
      });

      renderView();

      await waitFor(() => {
        expect(screen.getByText('5.0 GB free of 100.0 GB')).toBeInTheDocument();
      });

      const progressBar = screen.getByRole('progressbar', {
        name: 'Workshop storage partition capacity',
      });
      expect(progressBar).toBeInTheDocument();
      expect(progressBar).toHaveAttribute('aria-valuenow', '95');

      const innerBar = progressBar.querySelector('div');
      expect(innerBar).toHaveClass('bg-[var(--color-status-danger)]');
    });

    it('renders fallback notice without progressbar when storageStats is absent or totalBytes <= 0', async () => {
      vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
        ...mockDefaultSettings,
        storageStats: undefined,
      });

      renderView();

      await waitFor(() => {
        expect(
          screen.getByText('Volume capacity unknown until path is created and verified'),
        ).toBeInTheDocument();
      });

      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    });
  });

  describe('Steam Web API Key Vault Controls (REQ-03)', () => {
    it('renders Not configured badge, helper link to steamcommunity.com/dev/apikey, and submits entered key', async () => {
      renderView();

      const apiKeyTitle = await screen.findByText('Steam Web API Key (Workshop Search)');
      const apiKeySection = apiKeyTitle.closest('div[class*="rounded-xl"]') as HTMLElement;
      expect(within(apiKeySection).getByText('Not configured')).toBeInTheDocument();
      const apiKeyLink = screen.getByRole('link', { name: 'steamcommunity.com/dev/apikey' });
      expect(apiKeyLink).toHaveAttribute('href', 'https://steamcommunity.com/dev/apikey');

      const keyInput = screen.getByLabelText('Steam Web API Key');
      fireEvent.change(keyInput, { target: { value: '  MY_API_KEY_123  ' } });

      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => {
        expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
          expect.objectContaining({
            steamWebApiKey: 'MY_API_KEY_123',
          }),
        );
      });
    });

    it('supports Change Key, Keep Existing Key, and Clear Key flows when hasSteamWebApiKey is true', async () => {
      vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
        ...mockDefaultSettings,
        hasSteamWebApiKey: true,
      });

      renderView();

      await waitFor(() => {
        expect(screen.getByText('API Key Stored & Encrypted')).toBeInTheDocument();
      });

      // Toggle Change Key -> Keep Existing Key
      fireEvent.click(screen.getByRole('button', { name: 'Change Key' }));
      expect(screen.getByLabelText('Steam Web API Key')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Keep Existing Key' }));
      expect(screen.queryByLabelText('Steam Web API Key')).not.toBeInTheDocument();

      // Mark for clearing -> undo -> mark again and save
      fireEvent.click(screen.getByRole('button', { name: 'Clear Key' }));
      expect(screen.getByText('Will Clear on Save')).toBeInTheDocument();
      expect(
        screen.getByText(/Stored Steam Web API key will be removed when you save changes/i),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Keep Existing Key' }));
      expect(screen.getByText('API Key Stored & Encrypted')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Clear Key' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => {
        expect(apiClient.steam.updateSettings).toHaveBeenCalledWith(
          expect.objectContaining({
            steamWebApiKey: null,
          }),
        );
      });
    });
  });

  describe('Synchronous In-Flight Mutation Guards & Diagnostics Modal Dismissal (QA-01, QA-02)', () => {
    it('ignores rapid duplicate clicks on Save Changes, Clear Session Tokens, Authenticate Session, and Run Diagnostics (QA-01)', async () => {
      vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
        ...mockDefaultSettings,
        authMode: 'account',
        steamUsername: 'dayz_operator',
        hasPassword: true,
        sessionStatus: 'UNAUTHENTICATED',
      });

      let resolveUpdate!: (val: SteamSettingsDto) => void;
      vi.mocked(apiClient.steam.updateSettings).mockReturnValueOnce(
        new Promise(resolve => {
          resolveUpdate = resolve;
        }),
      );

      let resolveClear!: (val: { success: boolean; message: string }) => void;
      vi.mocked(apiClient.steam.clearSession).mockReturnValueOnce(
        new Promise(resolve => {
          resolveClear = resolve;
        }),
      );

      let resolveLogin!: (val: { success: boolean; message: string }) => void;
      vi.mocked(apiClient.steam.loginSession).mockReturnValueOnce(
        new Promise(resolve => {
          resolveLogin = resolve;
        }),
      );

      let resolveDiag!: (val: SteamDiagnosticsResultDto) => void;
      vi.mocked(apiClient.steam.runDiagnostics).mockReturnValueOnce(
        new Promise(resolve => {
          resolveDiag = resolve;
        }),
      );

      renderView();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeInTheDocument();
      });

      const saveBtn = screen.getByRole('button', { name: 'Save Changes' });
      fireEvent.change(screen.getByLabelText('Steam Username'), {
        target: { value: 'dayz_operator_2' },
      });
      fireEvent.click(saveBtn);
      fireEvent.click(saveBtn);
      await waitFor(() => {
        expect(apiClient.steam.updateSettings).toHaveBeenCalledTimes(1);
      });

      const clearBtn = screen.getByRole('button', { name: 'Clear Session Tokens' });
      fireEvent.click(clearBtn);
      fireEvent.click(clearBtn);
      await waitFor(() => {
        expect(apiClient.steam.clearSession).toHaveBeenCalledTimes(1);
      });

      const authBtn = screen.getByRole('button', { name: 'Authenticate Session' });
      fireEvent.click(authBtn);
      fireEvent.click(authBtn);
      await waitFor(() => {
        expect(apiClient.steam.loginSession).toHaveBeenCalledTimes(1);
      });

      const diagBtn = screen.getByRole('button', { name: 'Run Diagnostics' });
      fireEvent.click(diagBtn);
      fireEvent.click(diagBtn);
      await waitFor(() => {
        expect(apiClient.steam.runDiagnostics).toHaveBeenCalledTimes(1);
      });

      // While diagnostics is in flight (isBusy: true), Escape does not close modal
      pressEscape();
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      resolveUpdate(mockDefaultSettings);
      resolveClear({ success: true, message: 'Cleared' });
      resolveLogin({ success: true, message: 'Initiated' });
      resolveDiag(mockDiagnosticsResult);

      await waitFor(() => {
        expect(screen.getByText('Diagnostics Passed')).toBeInTheDocument();
      });

      // Once diagnostics settles (isBusy: false), Escape closes SteamDiagnosticsModal
      pressEscape();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});

describe('SteamSettingsView sign-in failures and working folder (AC-7, AC-8)', () => {
  let queryClient: QueryClient;

  const renderView = () => renderSteamView(queryClient);

  async function renderWithStream() {
    renderView();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Authenticate Session' })).toBeInTheDocument();
    });
    return bus;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    bus = createBus();
    vi.spyOn(showToast, 'success').mockReturnValue('toast-success-id');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-error-id');
    vi.spyOn(showToast, 'info').mockReturnValue('toast-info-id');

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({
      ...mockDefaultSettings,
      authMode: 'account',
      steamUsername: 'dayz_operator',
      hasPassword: true,
      sessionStatus: 'UNAUTHENTICATED',
    });
    vi.mocked(apiClient.steam.loginSession).mockResolvedValue({
      success: true,
      message: 'Initiated',
    });
  });

  it('opens no EventSource and requests no stream ticket when it mounts (AC-8)', async () => {
    const ctor = vi.fn();
    vi.stubGlobal('EventSource', ctor);
    vi.spyOn(apiClient.realtime, 'createTicket');

    await renderWithStream();

    expect(ctor).not.toHaveBeenCalled();
    expect(apiClient.realtime.createTicket).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('opens one dialog when a challenge arrives on this page (AC-7)', async () => {
    await renderWithStream();

    bus.emit('steam.auth.challenge', challenge());

    expect(await screen.findAllByRole('dialog')).toHaveLength(1);
  });

  it('does not reopen the dialog after the operator aborts it (AC-7)', async () => {
    vi.mocked(apiClient.steam.abortChallenge).mockResolvedValue({ success: true, message: 'x' });
    await renderWithStream();
    bus.emit('steam.auth.challenge', challenge());
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(apiClient.steam.abortChallenge).toHaveBeenCalledTimes(1);
  });

  it('labels the meta path as the SteamCMD working folder and says session files are not kept there (R-WEB-2)', async () => {
    renderView();

    await waitFor(() => {
      expect(screen.getByText('SteamCMD Working Folder')).toBeInTheDocument();
    });
    expect(
      screen.getByText(
        'Folder where SteamCMD runs are started. Session files are kept by SteamCMD next to its program, not here.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('SteamCMD Metadata & Cache Path')).not.toBeInTheDocument();
    expect(screen.queryByText(/authentication session tokens/i)).not.toBeInTheDocument();
  });

  it('shows no failure message before any failure', async () => {
    await renderWithStream();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the reason inline and a red toast for STEAM_PASSWORD_REJECTED', async () => {
    const es = await renderWithStream();

    act(() => {
      es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(showToast.error).toHaveBeenCalledWith(
      'Steam Password Rejected',
      'Steam did not accept the stored password. Update the password and sign in again.',
      undefined,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Steam did not accept the stored password. Update the password and sign in again.',
    );
  });

  it.each(['STEAM_LOGIN_PROMPT_TIMEOUT', 'VALIDATION_FAILED'])(
    'shows no failure message and no toast for the retired code %s',
    async code => {
      const es = await renderWithStream();

      act(() => {
        es.emit('steam.auth.failed', { code });
      });

      expect(showToast.error).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it('shows the SteamCMD reason inline and in the toast for STEAM_LOGIN_FAILED', async () => {
    const es = await renderWithStream();

    act(() => {
      es.emit('steam.auth.failed', { code: 'STEAM_LOGIN_FAILED', reason: 'Rate Limit Exceeded' });
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    const [title, description] = vi.mocked(showToast.error).mock.calls[0] ?? [];
    expect(title).toBe('Steam Sign-in Failed');
    expect(description).toContain('Rate Limit Exceeded');
    expect(screen.getByRole('alert')).toHaveTextContent('Rate Limit Exceeded');
  });

  it('removes the message when the operator starts a new sign-in', async () => {
    const es = await renderWithStream();
    act(() => {
      es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Authenticate Session' }));

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('removes the message when the session becomes AUTHENTICATED', async () => {
    const es = await renderWithStream();
    act(() => {
      es.emit('steam.auth.failed', { code: 'STEAM_PASSWORD_REJECTED' });
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();

    act(() => {
      es.emit('steam.auth.status', { status: 'AUTHENTICATED' });
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

describe('SteamCMD version after Run Diagnostics', () => {
  const OTHER_PATH = 'D:\\other\\steamcmd.exe';

  beforeEach(() => {
    vi.clearAllMocks();
    bus = createBus();
    vi.spyOn(showToast, 'success').mockReturnValue('s');
    vi.spyOn(showToast, 'info').mockReturnValue('i');
    vi.mocked(apiClient.steam.getSettings).mockResolvedValue({ ...mockDefaultSettings });
    vi.mocked(apiClient.steam.updateSettings).mockImplementation(async dto => ({
      ...mockDefaultSettings,
      ...dto,
    }));
    vi.mocked(apiClient.steam.getHealth).mockResolvedValue({
      status: 'ready',
      configuredPath: mockDefaultSettings.steamCmdPath,
      resolvedPath: mockDefaultSettings.steamCmdPath,
      workshopPathConfigured: true,
      reason: null,
      checkedAt: new Date().toISOString(),
    });
  });

  const open = async () => {
    renderSteamView(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await screen.findByText('Found');
  };
  const run = () => fireEvent.click(screen.getByRole('button', { name: 'Run Diagnostics' }));
  const savePath = async () => {
    fireEvent.change(screen.getByLabelText('SteamCMD Binary Path'), {
      target: { value: OTHER_PATH },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(apiClient.steam.updateSettings).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save Changes' })).toHaveAttribute(
        'aria-disabled',
        'true',
      ),
    );
  };

  it('shows the version for the checked path, and drops it after another path is saved', async () => {
    vi.mocked(apiClient.steam.runDiagnostics).mockResolvedValue({ ...mockDiagnosticsResult });
    await open();

    run();
    expect(await screen.findByText('Found · 1730000000')).toBeInTheDocument();
    await savePath();

    expect(screen.queryByText('Found · 1730000000')).not.toBeInTheDocument();
  });

  it('does not attach a late result to a path saved while diagnostics ran', async () => {
    let resolve!: (value: SteamDiagnosticsResultDto) => void;
    vi.mocked(apiClient.steam.runDiagnostics).mockReturnValue(
      new Promise(done => {
        resolve = done;
      }),
    );
    await open();

    run();
    await savePath();
    await act(async () => resolve({ ...mockDiagnosticsResult }));

    expect(screen.queryByText('Found · 1730000000')).not.toBeInTheDocument();
  });
});
