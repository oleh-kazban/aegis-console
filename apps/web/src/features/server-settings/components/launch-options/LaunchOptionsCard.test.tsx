import { type ReactNode, useState } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { EMPTY_LAUNCH_OPTIONS, type LaunchCommandPreviewDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { type LaunchOptionsFormState, toLaunchOptionsFormState } from './launch-options.utils';
import { LaunchOptionsCard, type LaunchOptionsCardProps } from './LaunchOptionsCard';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: { ...actual.apiClient.servers, getLaunchCommand: vi.fn() },
    },
  };
});

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const SERVER_ID = '55555555-5555-4555-a555-555555555555';

function context(overrides: Partial<LaunchCommandPreviewDto> = {}): LaunchCommandPreviewDto {
  return {
    serverId: SERVER_ID,
    platform: 'linux',
    mods: { modFolders: [], serverModFolders: ['@Admin'], missingFolderCount: 0 },
    command: {
      ready: true,
      executable: '',
      cwd: '',
      args: [],
      commandLine: '',
      segments: [],
      issues: [],
    },
    editLock: null,
    ...overrides,
  };
}

function Harness(props: Partial<LaunchOptionsCardProps>) {
  const [value, setValue] = useState<LaunchOptionsFormState>(
    toLaunchOptionsFormState(EMPTY_LAUNCH_OPTIONS),
  );
  return (
    <LaunchOptionsCard
      serverId={SERVER_ID}
      installPath="/opt/dayz"
      profilePath="profiles"
      gamePort={2302}
      value={value}
      onChange={setValue}
      errors={{}}
      disabled={false}
      hasUnsavedChanges={false}
      {...props}
    />
  );
}

function renderCard(props: Partial<LaunchOptionsCardProps> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Harness {...props} />
    </QueryClientProvider>,
  );
}

function renderedArgs(): (string | null | undefined)[] {
  const region = screen.getByRole('region', { name: /Compiled launch command/i });
  return within(within(region).getByRole('list', { name: 'Arguments' }))
    .getAllByRole('listitem')
    .map(item => item.querySelector('code')?.textContent);
}

describe('LaunchOptionsCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'error').mockReturnValue('toast-error-id');
  });

  it('gives the loading status region text equal to its label', () => {
    vi.mocked(apiClient.servers.getLaunchCommand).mockReturnValue(new Promise(() => undefined));
    renderCard();

    const status = screen.getByRole('status', { name: 'Loading compiled command' });
    expect(status).toHaveTextContent('Loading compiled command');
  });

  it('shows a loading state, then compiles the preview live from the form values', async () => {
    vi.mocked(apiClient.servers.getLaunchCommand).mockResolvedValue(context());
    renderCard();

    expect(screen.getByLabelText('Loading compiled command')).toBeInTheDocument();
    await screen.findByRole('region', { name: /Compiled launch command/i });
    expect(apiClient.servers.getLaunchCommand).toHaveBeenCalledWith(SERVER_ID);
    expect(renderedArgs()).toEqual([
      '-config=serverDZ.cfg',
      '-port=2302',
      '-profiles=profiles',
      '-BEpath=/opt/dayz/profiles/BattlEye',
      '-serverMod=@Admin',
    ]);

    fireEvent.change(screen.getByLabelText(/CPU Count/i), { target: { value: '6' } });
    fireEvent.click(screen.getByLabelText(/Script debug/i));
    expect(renderedArgs()).toEqual([
      '-config=serverDZ.cfg',
      '-port=2302',
      '-profiles=profiles',
      '-BEpath=/opt/dayz/profiles/BattlEye',
      '-serverMod=@Admin',
      '-cpuCount=6',
      '-scriptDebug=true',
    ]);
    expect(screen.getByText(/Script debug adds diagnostic output/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/FPS Limit/i), { target: { value: '500' } });
    expect(
      screen.getByText('The server cannot be launched with these settings'),
    ).toBeInTheDocument();
  });

  it('renders inline field errors and disables every control while locked', async () => {
    vi.mocked(apiClient.servers.getLaunchCommand).mockResolvedValue(context());
    renderCard({
      disabled: true,
      errors: { 'launchOptions.cpuCount': 'CPU count must be between 1 and 64' },
    });

    expect(screen.getByText('CPU count must be between 1 and 64')).toBeInTheDocument();
    expect(screen.getByLabelText(/CPU Count/i)).toBeDisabled();
    expect(screen.getByLabelText(/FPS Limit/i)).toBeDisabled();
    expect(screen.getByLabelText(/File patching/i)).toBeDisabled();
    await screen.findByRole('region', { name: /Compiled launch command/i });
  });

  it('shows an inline notice without a toast when the launch context fails to load', async () => {
    vi.mocked(apiClient.servers.getLaunchCommand).mockRejectedValue(new Error('offline'));
    renderCard();

    await waitFor(() => {
      expect(screen.getByText('Compiled command unavailable')).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('region', { name: /Compiled launch command/i }),
    ).not.toBeInTheDocument();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('keeps the launch blocked when the server cannot find a mod folder', async () => {
    const preview = context();
    vi.mocked(apiClient.servers.getLaunchCommand).mockResolvedValue({
      ...preview,
      command: {
        ...preview.command,
        ready: false,
        issues: [
          {
            severity: 'error',
            code: 'LAUNCH_MOD_FOLDER_NOT_FOUND',
            message: 'Mod folders not resolved: "Admin" has no folder.',
            field: 'mods',
          },
        ],
      },
    });
    renderCard();

    expect(await screen.findByText(/"Admin" has no folder/)).toBeInTheDocument();
    expect(
      screen.getByText('The server cannot be launched with these settings'),
    ).toBeInTheDocument();
  });

  it('shows form errors next to a mod folder problem and drops form warnings', async () => {
    const preview = context();
    vi.mocked(apiClient.servers.getLaunchCommand).mockResolvedValue({
      ...preview,
      command: {
        ...preview.command,
        ready: false,
        issues: [
          {
            severity: 'error',
            code: 'LAUNCH_MOD_FOLDER_NOT_FOUND',
            message: 'Mod folders not resolved: "Admin" has no folder.',
            field: 'mods',
          },
        ],
      },
    });
    renderCard();
    await screen.findByText(/"Admin" has no folder/);

    fireEvent.click(screen.getByLabelText(/Script debug/i));
    fireEvent.change(screen.getByLabelText(/FPS Limit/i), { target: { value: '500' } });

    expect(screen.getByText(/"Admin" has no folder/)).toBeInTheDocument();
    expect(screen.getByText(/Launch options are invalid/)).toBeInTheDocument();
    expect(screen.queryByText(/Script debug adds diagnostic output/i)).not.toBeInTheDocument();
  });
});
