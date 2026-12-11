import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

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
      },
    },
  };
});

function renderButtons(status: 'stopped' | 'running' | 'starting') {
  const server = serverSummary({ status });
  vi.mocked(apiClient.servers.get).mockResolvedValue(serverDetail({ status }));
  return renderWithQueryClient(<ServerPowerButtons server={server} />, [server]);
}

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
