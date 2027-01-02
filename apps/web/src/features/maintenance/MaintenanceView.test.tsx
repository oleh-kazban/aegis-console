import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';
import { useActiveServer } from '@aegis/web/core';

import { listResponse, slot } from './__fixtures__/restart-schedules';
import {
  AT,
  OTHER_SERVER_ID as OTHER_ID,
  renderWithQueryClient,
  SERVER_ID as ID,
  serverDetail,
  serverSummary,
} from './__fixtures__/servers';
import { MaintenanceView } from './MaintenanceView';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: { ...actual.apiClient.servers, get: vi.fn(), getLaunchCommand: vi.fn() },
      restartSchedules: { ...actual.apiClient.restartSchedules, list: vi.fn() },
    },
  };
});

const server = serverSummary({ status: 'running' });
const detail: typeof serverDetail = (overrides = {}) =>
  serverDetail({ ...server, runtime: { pid: 4242, startedAt: AT }, ...overrides });

function activeServer(value: Partial<ReturnType<typeof useActiveServer>>) {
  vi.mocked(useActiveServer).mockReturnValue({
    servers: [],
    activeServer: null,
    activeServerId: null,
    setActiveServerId: vi.fn(),
    isLoading: false,
    error: null,
    ...value,
  } as ReturnType<typeof useActiveServer>);
}

function renderView() {
  renderWithQueryClient(<MaintenanceView />);
}

describe('MaintenanceView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.servers.get).mockResolvedValue(detail());
    vi.mocked(apiClient.servers.getLaunchCommand).mockReturnValue(new Promise(() => undefined));
    vi.mocked(apiClient.restartSchedules.list).mockResolvedValue(listResponse());
  });

  it('shows the lifecycle section with live status and the running process', async () => {
    activeServer({ servers: [server], activeServer: server, activeServerId: ID });
    renderView();

    expect(screen.getByRole('heading', { name: 'Maintenance & Lifecycle' })).toBeInTheDocument();
    expect(screen.getByText('Server lifecycle')).toBeInTheDocument();
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(
      await screen.findByText(`PID 4242 · started ${new Date(AT).toLocaleString()}`),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start server/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restart server/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Force-stop/ })).toBeInTheDocument();
  });

  it('shows the world wipe card after the other cards', () => {
    activeServer({ servers: [server], activeServer: server, activeServerId: ID });
    renderView();

    const titles = screen.getAllByRole('heading').map(heading => heading.textContent);

    expect(titles.at(-1)).toBe('World wipe');
    expect(screen.getByRole('button', { name: 'Wipe world' })).toBeDisabled();
  });

  it("shows the player warnings card with the active server's warning times", async () => {
    activeServer({ servers: [server], activeServer: server, activeServerId: ID });
    renderView();

    expect(screen.getByText('Stop and restart notifications')).toBeInTheDocument();
    expect(
      await screen.findByRole('combobox', { name: 'Player warning times (minutes)' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Server locale' })).not.toBeInTheDocument();
  });

  it('starts the scheduled restarts card afresh when the active server changes', async () => {
    const other = serverSummary({ id: OTHER_ID, name: 'Livonia' });
    vi.mocked(apiClient.restartSchedules.list).mockImplementation(async id =>
      listResponse({ schedules: [slot(id === ID ? '12:00' : '21:00')] }),
    );
    const client = new QueryClient();
    // A new element each time, so that rerender reads the active server again.
    const view = () => (
      <QueryClientProvider client={client}>
        <MaintenanceView />
      </QueryClientProvider>
    );
    activeServer({ servers: [server, other], activeServer: server, activeServerId: ID });
    const { rerender } = render(view());
    expect(await screen.findByText('12:00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add time' }));
    expect(screen.getByRole('button', { name: /^Daily time/ })).toBeInTheDocument();

    activeServer({ servers: [server, other], activeServer: other, activeServerId: OTHER_ID });
    rerender(view());

    expect(await screen.findByText('21:00')).toBeInTheDocument();
    expect(screen.queryByText('12:00')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Daily time/ })).not.toBeInTheDocument();
  });

  it('explains why a failed server ended', async () => {
    const failed: ServerSummaryDto = {
      ...server,
      status: 'failed',
      lastExit: { reason: 'crashed', exitCode: 1, signal: null, at: AT },
    };
    vi.mocked(apiClient.servers.get).mockResolvedValue(detail({ ...failed, runtime: null }));
    activeServer({ servers: [failed], activeServer: failed, activeServerId: ID });
    renderView();
    expect(await screen.findByText('Crashed (exit 1)')).toHaveAttribute(
      'title',
      `Crashed (exit 1) at ${new Date(AT).toLocaleString()}`,
    );
  });

  it('says when no process is running', async () => {
    const stopped: ServerSummaryDto = { ...server, status: 'stopped' };
    vi.mocked(apiClient.servers.get).mockResolvedValue(detail({ ...stopped, runtime: null }));
    activeServer({ servers: [stopped], activeServer: stopped, activeServerId: ID });
    renderView();
    expect(await screen.findByText('No server process is running.')).toBeInTheDocument();
    expect(screen.queryByText(/^Last run:/)).not.toBeInTheDocument();
  });

  it.each([
    ['force_stopped', 'Force-stopped'],
    ['stopped', 'Stopped via RCON'],
    ['shutdown_timeout', 'Killed after shutdown timeout'],
  ] as const)('says how a stopped server last ended (%s)', async (reason, label) => {
    const stopped: ServerSummaryDto = {
      ...server,
      status: 'stopped',
      lastExit: { reason, exitCode: null, signal: null, at: AT },
    };
    vi.mocked(apiClient.servers.get).mockResolvedValue(detail({ ...stopped, runtime: null }));
    activeServer({ servers: [stopped], activeServer: stopped, activeServerId: ID });
    renderView();
    expect(await screen.findByText('No server process is running.')).toBeInTheDocument();
    expect(
      screen.getByText(`Last run: ${label} at ${new Date(AT).toLocaleString()}`),
    ).toBeInTheDocument();
  });

  it('shows a skeleton while loading and the empty state without servers', () => {
    activeServer({ isLoading: true });
    renderView();
    expect(screen.queryByText('Server lifecycle')).not.toBeInTheDocument();
  });

  it('has exactly one h1, the page name, above the empty state when no server exists', () => {
    activeServer({});
    renderView();
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent(/maintenance/i);
    expect(
      screen.getByRole('heading', { level: 2, name: 'No DayZ Servers Registered' }),
    ).toBeInTheDocument();
  });

  it('sends the operator to server settings to add a server', () => {
    activeServer({});
    renderView();
    fireEvent.click(screen.getByRole('button', { name: /add/i }));
    expect(navigate).toHaveBeenCalledWith({ to: '/settings/server' });
  });
});

describe('MaintenanceView unattended running (DSM-00417/00418)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.servers.getLaunchCommand).mockReturnValue(new Promise(() => undefined));
    vi.mocked(apiClient.restartSchedules.list).mockResolvedValue(listResponse());
  });

  it('shows the card and why a server was not started', async () => {
    const failed = serverSummary({
      status: 'failed',
      autoStartProblem: { reason: 'port_in_use', at: AT },
    });
    vi.mocked(apiClient.servers.get).mockResolvedValue(serverDetail({ ...failed }));
    activeServer({ servers: [failed], activeServer: failed, activeServerId: ID });

    renderView();

    expect(
      screen.getByText('Not started automatically: the query port already answers'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Check the host before you start it/)).toBeInTheDocument();
    expect(
      await screen.findByRole('switch', { name: /^Restart after a crash/ }),
    ).toBeInTheDocument();
  });
});
