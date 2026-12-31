import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type {
  BackgroundTaskDto,
  ServerUpdateStatusDto,
  SteamCmdHealthDto,
} from '@aegis/api-contracts';

import { ServerUpdatesCard } from './ServerUpdatesCard';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
);
vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: toast,
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

const NOW = '2026-12-20T10:00:00.000Z';
const TASK_ID = '33333333-3333-4333-8333-333333333333';

const HEALTH_READY: SteamCmdHealthDto = {
  status: 'ready',
  configuredPath: 'C:\\steamcmd\\steamcmd.exe',
  resolvedPath: 'C:\\steamcmd\\steamcmd.exe',
  workshopPathConfigured: true,
  reason: null,
  checkedAt: NOW,
};

const STATUS: ServerUpdateStatusDto = {
  status: 'update_available',
  appId: 223350,
  branch: 'public',
  installedBuildId: '100',
  latestBuildId: '200',
  installedUpdatedAt: null,
  checkedAt: NOW,
  reason: 'Newer build on Steam',
};

function makeTask(overrides: Partial<BackgroundTaskDto> = {}): BackgroundTaskDto {
  return {
    id: TASK_ID,
    kind: 'server_update',
    serverId: 'srv-1',
    label: 'Updating DayZ server',
    state: 'running',
    progress: { percent: 40, phase: 'downloading' },
    message: null,
    errorCode: null,
    startedAt: NOW,
    finishedAt: null,
    ...overrides,
  };
}

function renderCard(status: 'running' | 'stopped' = 'stopped') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ServerUpdatesCard server={{ id: 'srv-1', name: 'Main', status }} />
    </QueryClientProvider>,
  );
  return queryClient;
}

const button = (name: RegExp) => screen.getByRole('button', { name });

describe('ServerUpdatesCard', () => {
  beforeEach(() => {
    vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue(HEALTH_READY);
    vi.spyOn(apiClient.servers, 'getUpdateStatus').mockResolvedValue(STATUS);
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the update status, build summary and reason', async () => {
    renderCard();

    expect(await screen.findByText('Update available')).toBeInTheDocument();
    expect(screen.getByText('Installed: 100 · Latest: 200 (public)')).toBeInTheDocument();
    expect(screen.getByText('Newer build on Steam')).toBeInTheDocument();
  });

  it('shows a dash for missing build ids', async () => {
    vi.spyOn(apiClient.servers, 'getUpdateStatus').mockResolvedValue({
      ...STATUS,
      status: 'unknown',
      installedBuildId: null,
      latestBuildId: null,
      reason: null,
    });

    renderCard();

    expect(await screen.findByText('Build unknown')).toBeInTheDocument();
    expect(screen.getByText('Installed: — · Latest: — (public)')).toBeInTheDocument();
  });

  it('shows a placeholder while the status is not available', async () => {
    vi.spyOn(apiClient.servers, 'getUpdateStatus').mockRejectedValue(new Error('offline'));

    renderCard();

    expect(await screen.findByText('—')).toBeInTheDocument();
  });

  it('checks for updates with refresh, stores the result and toasts', async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByText('Update available');
    const check = vi
      .mocked(apiClient.servers.getUpdateStatus)
      .mockResolvedValue({ ...STATUS, status: 'up_to_date', reason: null });

    await user.click(button(/check for updates/i));

    await waitFor(() => expect(check).toHaveBeenLastCalledWith('srv-1', { refresh: true }));
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
    expect(toast.info).toHaveBeenCalledWith('Update Check Complete', 'Up to date');
  });

  it('raises an error toast when the update check fails', async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByText('Update available');
    vi.mocked(apiClient.servers.getUpdateStatus).mockRejectedValue(new Error('boom'));

    await user.click(button(/check for updates/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toBe('Failed to Check for Updates');
  });

  it('starts an update, refreshes the task list and toasts', async () => {
    const user = userEvent.setup();
    const trigger = vi
      .spyOn(apiClient.servers, 'triggerUpdate')
      .mockResolvedValue({ task: makeTask() });
    renderCard();
    await screen.findByText('Update available');

    await user.click(button(/update server/i));

    await waitFor(() => expect(trigger).toHaveBeenCalledWith('srv-1', { mode: 'update' }));
    expect(toast.success).toHaveBeenCalledWith(
      'Server Update Started',
      expect.stringContaining('SteamCMD is running in the background'),
    );
    await waitFor(() => expect(apiClient.tasks.list).toHaveBeenCalledTimes(2));
  });

  it('shows the update button busy while the update request is pending', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'triggerUpdate').mockReturnValue(new Promise(() => undefined));
    renderCard();
    await screen.findByText('Update available');

    await user.click(button(/update server/i));

    await waitFor(() => expect(button(/update server/i)).toHaveAttribute('aria-busy', 'true'));
    expect(button(/verify server files/i)).not.toHaveAttribute('aria-busy', 'true');
  });

  it('asks for confirmation before verifying and starts verification once confirmed', async () => {
    const user = userEvent.setup();
    const trigger = vi
      .spyOn(apiClient.servers, 'triggerUpdate')
      .mockResolvedValue({ task: makeTask({ kind: 'server_verify' }) });
    renderCard();
    await screen.findByText('Update available');

    await user.click(button(/verify server files/i));
    expect(screen.getByText('Verify DayZ Server Files?')).toBeInTheDocument();
    expect(trigger).not.toHaveBeenCalled();
    await user.click(screen.getAllByRole('button', { name: /verify server files/i }).at(-1)!);

    await waitFor(() => expect(trigger).toHaveBeenCalledWith('srv-1', { mode: 'verify' }));
    expect(toast.success).toHaveBeenCalledWith('Server Verification Started', expect.any(String));
    await waitFor(() =>
      expect(screen.queryByText('Verify DayZ Server Files?')).not.toBeInTheDocument(),
    );
  });

  it('closes the verify confirmation on cancel without calling the API', async () => {
    const user = userEvent.setup();
    const trigger = vi.spyOn(apiClient.servers, 'triggerUpdate');
    renderCard();
    await screen.findByText('Update available');

    await user.click(button(/verify server files/i));
    await user.click(button(/^cancel$/i));

    expect(screen.queryByText('Verify DayZ Server Files?')).not.toBeInTheDocument();
    expect(trigger).not.toHaveBeenCalled();
  });

  it('closes the dialog and raises an error toast when the update request fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'triggerUpdate').mockRejectedValue(new ApiError('busy', 409));
    renderCard();
    await screen.findByText('Update available');

    await user.click(button(/verify server files/i));
    await user.click(screen.getAllByRole('button', { name: /verify server files/i }).at(-1)!);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByText('Verify DayZ Server Files?')).not.toBeInTheDocument();
  });

  it('disables update and verify while the server runs and explains why', async () => {
    renderCard('running');
    await screen.findByText('Update available');

    expect(button(/update server/i)).toBeDisabled();
    expect(button(/update server/i)).toHaveAttribute(
      'title',
      'Stop the server before updating or verifying server files.',
    );
    expect(button(/verify server files/i)).toBeDisabled();
    expect(
      screen.getAllByText('Stop the server before updating or verifying server files.'),
    ).not.toHaveLength(0);
  });

  describe('when SteamCMD is not ready', () => {
    const REASON = 'SteamCMD is not configured or unavailable. Configure it in Steam Settings.';
    const ACTIONS = [/check for updates/i, /update server/i, /verify server files/i];

    const renderUnready = async (status: 'running' | 'stopped' = 'stopped') => {
      vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue({
        ...HEALTH_READY,
        status: 'not_found',
      });
      renderCard(status);
      await screen.findByText('Update available');
      await screen.findByRole('link', { name: 'Open Steam Settings' });
    };

    it.each(['running', 'stopped'] as const)(
      'keeps every action focusable and aria-disabled while the server is %s',
      async status => {
        await renderUnready(status);

        for (const name of ACTIONS) {
          expect(button(name)).toHaveAttribute('aria-disabled', 'true');
          expect(button(name)).not.toHaveAttribute('disabled');
          act(() => button(name).focus());
          expect(button(name)).toHaveFocus();
          expect(screen.getByRole('tooltip')).toHaveTextContent(REASON);
          act(() => button(name).blur());
        }
        expect(screen.getByRole('link', { name: 'Open Steam Settings' })).toHaveAttribute(
          'href',
          '/settings/steam',
        );
      },
    );

    it('does nothing on click or keyboard', async () => {
      const user = userEvent.setup();
      const trigger = vi.spyOn(apiClient.servers, 'triggerUpdate');
      await renderUnready();
      const statusCalls = vi.mocked(apiClient.servers.getUpdateStatus).mock.calls.length;

      for (const name of ACTIONS) {
        await user.click(button(name));
        act(() => button(name).focus());
        await user.keyboard('{Enter}');
        await user.keyboard(' ');
      }

      expect(trigger).not.toHaveBeenCalled();
      expect(apiClient.servers.getUpdateStatus).toHaveBeenCalledTimes(statusCalls);
      expect(screen.queryByText('Verify DayZ Server Files?')).not.toBeInTheDocument();
    });
  });

  it('only disables the buttons while the SteamCMD status is still loading', async () => {
    vi.spyOn(apiClient.steam, 'getHealth').mockReturnValue(new Promise(() => undefined));
    renderCard();
    await screen.findByText('Update available');

    expect(button(/update server/i)).toBeDisabled();
    expect(button(/update server/i)).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('link', { name: 'Open Steam Settings' })).not.toBeInTheDocument();
  });

  it('shows the running update task with progress and disables the actions', async () => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
      tasks: [
        makeTask(),
        makeTask({ id: '44444444-4444-4444-8444-444444444444', serverId: 'other' }),
      ],
    });
    renderCard();

    expect(await screen.findByText('Updating DayZ server')).toBeInTheDocument();
    expect(screen.getByText('downloading')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Updating DayZ server' })).toBeInTheDocument();
    expect(button(/update server/i)).toBeDisabled();
    expect(button(/check for updates/i)).toBeDisabled();
  });

  it('prefers the task message and hides the value for an indeterminate task', async () => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
      tasks: [
        makeTask({
          kind: 'server_verify',
          message: 'Validating files',
          progress: { percent: null, phase: 'verifying' },
        }),
      ],
    });
    renderCard();

    expect(await screen.findByText('Validating files')).toBeInTheDocument();
    expect(screen.queryByText('verifying')).not.toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('ignores finished tasks and tasks of other kinds', async () => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
      tasks: [makeTask({ state: 'succeeded' }), makeTask({ kind: 'mod_download' })],
    });
    renderCard();
    await screen.findByText('Update available');

    expect(screen.queryByText('Updating DayZ server')).not.toBeInTheDocument();
    expect(button(/update server/i)).toBeEnabled();
  });
});
