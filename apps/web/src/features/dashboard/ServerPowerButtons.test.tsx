import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';
import { serverQueryKeys } from '@aegis/web/core';

import {
  AT,
  launchPreview,
  renderWithQueryClient,
  SERVER_ID,
  serverDetail,
  serverSummary,
} from '../maintenance/__fixtures__/servers';

import { ServerPowerButtons } from './ServerPowerButtons';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: {
        ...actual.apiClient.servers,
        get: vi.fn(),
        getLaunchCommand: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        forceStop: vi.fn(),
        cancelStop: vi.fn(),
      },
    },
  };
});

function renderButtons(status: 'stopped' | 'running' | 'starting') {
  const server = serverSummary({ status });
  vi.mocked(apiClient.servers.get).mockResolvedValue(serverDetail({ status }));
  return renderWithQueryClient(<ServerPowerButtons server={server} />, [server]);
}

const pendingIn = (ms: number) => ({
  requestedAt: AT,
  executeAt: new Date(Date.now() + ms).toISOString(),
});

/** A running server whose detail has loaded, with an optional pending stop or restart. */
async function renderRunning(overrides: Parameters<typeof serverDetail>[0] = {}) {
  const server = serverSummary({ status: 'running' });
  vi.mocked(apiClient.servers.get).mockResolvedValue(
    serverDetail({ status: 'running', ...overrides }),
  );
  const queryClient = renderWithQueryClient(<ServerPowerButtons server={server} />, [server]);
  await waitFor(() =>
    expect(queryClient.getQueryData(serverQueryKeys.detail(SERVER_ID))).toBeDefined(),
  );
  return queryClient;
}

const stopButton = () => screen.getByRole('button', { name: /^Stop server$/ });
const restartButton = () => screen.getByRole('button', { name: /^Restart server$/ });

describe('ServerPowerButtons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('toast-success');
    vi.mocked(apiClient.servers.getLaunchCommand).mockResolvedValue(launchPreview());
    vi.mocked(apiClient.servers.start).mockResolvedValue(
      serverDetail({ status: 'starting', runtime: { pid: 1, startedAt: AT } }),
    );
    vi.mocked(apiClient.servers.stop).mockResolvedValue(serverDetail({ status: 'stopping' }));
    vi.mocked(apiClient.servers.forceStop).mockResolvedValue(serverDetail({ status: 'stopped' }));
  });

  it('offers only Start while the server is stopped, and starts it', async () => {
    renderButtons('stopped');
    const start = screen.getByRole('button', { name: /Start server/ });
    expect(screen.queryByRole('button', { name: /Stop server/ })).not.toBeInTheDocument();
    await waitFor(() => expect(start).not.toHaveAttribute('aria-disabled'));

    fireEvent.click(start);

    await waitFor(() => expect(apiClient.servers.start).toHaveBeenCalledWith(SERVER_ID));
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
  });

  it('offers Restart and Stop while running, and Stop asks through the dialog first', async () => {
    renderButtons('running');
    expect(screen.getByRole('button', { name: /Restart server/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start server/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Stop server$/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(apiClient.servers.stop).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Stop now' }));
    await waitFor(() =>
      expect(apiClient.servers.stop).toHaveBeenCalledWith(SERVER_ID, { delaySec: 0 }),
    );
  });

  it('keeps Start inert, with the reason, while the server is starting', () => {
    renderButtons('starting');
    const start = screen.getByRole('button', { name: /Start server/ });

    expect(start).toHaveAttribute('aria-disabled', 'true');
    expect(start).toHaveAttribute('title');
    fireEvent.click(start);
    expect(apiClient.servers.start).not.toHaveBeenCalled();
  });

  it('force-stops only after a confirmation', async () => {
    renderButtons('running');

    fireEvent.click(screen.getByRole('button', { name: /^Force-stop$/ }));
    expect(apiClient.servers.forceStop).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: /^Force-stop$/ }),
    );
    await waitFor(() => expect(apiClient.servers.forceStop).toHaveBeenCalledWith(SERVER_ID));
  });

  it.each([
    {
      kind: 'stop',
      restartRequested: false,
      noun: 'Stop',
      verb: 'Stops',
      toast: 'Scheduled Stop Cancelled',
    },
    {
      kind: 'restart',
      restartRequested: true,
      noun: 'Restart',
      verb: 'Restarts',
      toast: 'Scheduled Restart Cancelled',
    },
  ])(
    'shows the time, countdown and Cancel of a pending $kind, and cancels it with a toast',
    async ({ kind, restartRequested, noun, verb, toast }) => {
      const pendingStop = pendingIn(120_000);
      vi.mocked(apiClient.servers.cancelStop).mockResolvedValue(
        serverDetail({ status: 'running' }),
      );
      await renderRunning({ pendingStop, restartRequested });
      const time = new Date(pendingStop.executeAt).toLocaleTimeString('en-US');

      expect(await screen.findByText(`${noun} scheduled for ${time}`)).toBeInTheDocument();
      expect(screen.getByText(new RegExp(`^${verb} in [12]:\\d\\d$`))).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: `Cancel scheduled ${kind}` }));

      await waitFor(() =>
        expect(showToast.success).toHaveBeenCalledWith(
          toast,
          '"Namalsk" keeps running. Players have been told.',
          undefined,
        ),
      );
      expect(apiClient.servers.cancelStop).toHaveBeenCalledWith(SERVER_ID);
      await waitFor(() =>
        expect(screen.queryByText(`${noun} scheduled for ${time}`)).not.toBeInTheDocument(),
      );
    },
  );

  it.each([
    [false, 'Stopping now…'],
    [true, 'Restarting now…'],
  ])('says it is happening once the countdown is over (restart: %s)', async (restart, text) => {
    await renderRunning({ pendingStop: pendingIn(-1000), restartRequested: restart });

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('shows no schedule and no Cancel when nothing is pending', async () => {
    await renderRunning();

    expect(screen.queryByText(/scheduled for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancel scheduled/ })).not.toBeInTheDocument();
  });

  it('blocks Stop and Restart while a stop is pending', async () => {
    await renderRunning({ pendingStop: pendingIn(120_000) });
    await screen.findByRole('button', { name: 'Cancel scheduled stop' });

    for (const button of [stopButton(), restartButton()]) {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(apiClient.servers.stop).not.toHaveBeenCalled();
  });

  describe('while a restart is pending', () => {
    const openConfirmation = async () => {
      await renderRunning({ pendingStop: pendingIn(120_000), restartRequested: true });
      await screen.findByRole('button', { name: 'Cancel scheduled restart' });
      fireEvent.click(stopButton());
      return within(screen.getByRole('alertdialog'));
    };

    it('keeps Restart blocked and Stop enabled', async () => {
      await renderRunning({ pendingStop: pendingIn(120_000), restartRequested: true });
      await screen.findByRole('button', { name: 'Cancel scheduled restart' });

      expect(restartButton()).toHaveAttribute('aria-disabled', 'true');
      expect(stopButton()).not.toHaveAttribute('aria-disabled');
      expect(stopButton()).not.toHaveAttribute('title');
      fireEvent.click(restartButton());
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('asks first, saying the restart is cancelled and players get no countdown', async () => {
      await openConfirmation();

      expect(screen.getByRole('alertdialog')).toHaveTextContent(
        'The pending restart is cancelled. The server stops right away and players get no countdown.',
      );
      expect(apiClient.servers.stop).not.toHaveBeenCalled();
    });

    it('stops immediately once confirmed', async () => {
      const confirmation = await openConfirmation();

      fireEvent.click(confirmation.getByRole('button', { name: 'Stop now' }));

      await waitFor(() =>
        expect(apiClient.servers.stop).toHaveBeenCalledWith(SERVER_ID, { delaySec: 0 }),
      );
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    it('closes the confirmation with the restart and does not reopen it for a later one', async () => {
      const pending = { pendingStop: pendingIn(120_000), restartRequested: true };
      const queryClient = await renderRunning(pending);
      await screen.findByRole('button', { name: 'Cancel scheduled restart' });
      fireEvent.click(stopButton());
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      const setDetail = (overrides: Parameters<typeof serverDetail>[0]) =>
        act(() => {
          queryClient.setQueryData(
            serverQueryKeys.detail(SERVER_ID),
            serverDetail({ status: 'running', ...overrides }),
          );
        });

      setDetail({});
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      setDetail(pending);
      await screen.findByRole('button', { name: 'Cancel scheduled restart' });

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(apiClient.servers.stop).not.toHaveBeenCalled();
    });

    it('changes nothing when the confirmation is dismissed', async () => {
      const confirmation = await openConfirmation();

      fireEvent.click(confirmation.getByRole('button', { name: 'Keep running' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(apiClient.servers.stop).not.toHaveBeenCalled();
      expect(apiClient.servers.cancelStop).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Cancel scheduled restart' })).toBeInTheDocument();
    });
  });

  it('hides Force-stop when nothing runs', () => {
    renderButtons('stopped');
    expect(screen.queryByRole('button', { name: /^Force-stop$/ })).not.toBeInTheDocument();
  });

  it('keeps Force-stop reachable while the server is starting', () => {
    renderButtons('starting');
    expect(screen.getByRole('button', { name: /^Force-stop$/ })).not.toHaveAttribute(
      'aria-disabled',
    );
  });
});
