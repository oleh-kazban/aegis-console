import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import { useActiveServer } from '@aegis/web/core';

import { ServerSelector } from './ServerSelector';

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));

describe('ServerSelector', () => {
  const mockServers: ServerSummaryDto[] = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'DayZ Chernarus',
      description: null,
      status: 'running',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      isDefault: true,
      lastExit: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      name: 'DayZ Livonia',
      description: null,
      status: 'stopped',
      gamePort: 2402,
      queryPort: 27017,
      rconPort: 2311,
      isDefault: false,
      lastExit: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      name: 'DayZ Sakhal',
      description: null,
      status: 'starting',
      gamePort: 2502,
      queryPort: 27018,
      rconPort: 2312,
      isDefault: false,
      lastExit: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: '44444444-4444-4444-4444-444444444444',
      name: 'DayZ Deathmatch',
      description: null,
      status: 'failed',
      gamePort: 2602,
      queryPort: 27019,
      rconPort: 2313,
      isDefault: false,
      lastExit: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const setActiveServerIdMock = vi.fn();
  const onAddServerMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useActiveServer).mockReturnValue({
      servers: mockServers,
      activeServer: mockServers[0],
      activeServerId: mockServers[0].id,
      setActiveServerId: setActiveServerIdMock,
      isLoading: false,
      error: null,
    });
  });

  it('renders active server name and localized Running status badge', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    expect(screen.getByText('DayZ Chernarus')).toBeInTheDocument();
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.queryByText('Connected')).not.toBeInTheDocument();
  });

  it('describes the status to assistive technology without changing the trigger name', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);
    const trigger = screen.getByRole('button', { name: 'Select DayZ server instance' });
    expect(trigger).toHaveAccessibleDescription('Status: Running.');
  });

  it('explains an unexpected exit with reason, exit code and time (DSM-00164)', () => {
    const at = '2026-11-17T10:00:00.000Z';
    const failed: ServerSummaryDto = {
      ...mockServers[0],
      status: 'failed',
      lastExit: { reason: 'crashed', exitCode: 1, signal: null, at },
    };
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [failed],
      activeServer: failed,
      activeServerId: failed.id,
      setActiveServerId: setActiveServerIdMock,
      isLoading: false,
      error: null,
    });
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const status = screen.getByText('Failed · Crashed (exit 1)');
    const description = `Crashed (exit 1) at ${new Date(at).toLocaleString()}`;
    expect(status.closest('[title]')).toHaveAttribute('title', description);
    expect(
      screen.getByRole('button', { name: 'Select DayZ server instance' }),
    ).toHaveAccessibleDescription(`Status: Failed. ${description}.`);
  });

  it('does not show a reason for a regular stop', () => {
    const stopped: ServerSummaryDto = {
      ...mockServers[0],
      status: 'stopped',
      lastExit: { reason: 'stopped', exitCode: 0, signal: null, at: '2026-11-17T10:00:00.000Z' },
    };
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [stopped],
      activeServer: stopped,
      activeServerId: stopped.id,
      setActiveServerId: setActiveServerIdMock,
      isLoading: false,
      error: null,
    });
    render(<ServerSelector onAddServer={onAddServerMock} />);
    expect(screen.getByText('Stopped')).toBeInTheDocument();
    expect(screen.queryByText(/·/)).not.toBeInTheDocument();
  });

  it('re-renders with the new status when the server list changes (live updates)', () => {
    const { rerender } = render(<ServerSelector onAddServer={onAddServerMock} />);
    expect(screen.getByText('Running')).toBeInTheDocument();

    const stopping: ServerSummaryDto = { ...mockServers[0], status: 'stopping' };
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [stopping, ...mockServers.slice(1)],
      activeServer: stopping,
      activeServerId: stopping.id,
      setActiveServerId: setActiveServerIdMock,
      isLoading: false,
      error: null,
    });
    rerender(<ServerSelector onAddServer={onAddServerMock} />);
    expect(screen.getByText('Stopping')).toBeInTheDocument();
  });

  it('toggles dropdown popover on trigger click', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByText('DayZ Livonia')).toBeInTheDocument();
    expect(screen.getByText('DayZ Sakhal')).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('selects another server when clicked in the list', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    fireEvent.click(trigger);

    const livoniaOption = screen.getByRole('option', { name: /dayz livonia/i });
    fireEvent.click(livoniaOption);

    expect(setActiveServerIdMock).toHaveBeenCalledWith('22222222-2222-2222-2222-222222222222');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('filters servers by search query when list has > 3 servers', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    fireEvent.click(trigger);

    const searchInput = screen.getByPlaceholderText('Filter servers...');
    fireEvent.change(searchInput, { target: { value: 'Sakhal' } });

    expect(screen.getByText('DayZ Sakhal')).toBeInTheDocument();
    expect(screen.queryByText('DayZ Livonia')).not.toBeInTheDocument();
  });

  it('closes popover on Escape key', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    // Key other than Escape does not close
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes popover on click outside', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    // Click inside container does not close
    fireEvent.mouseDown(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('renders the Add new server entry unconditionally inside the dropdown', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    fireEvent.click(trigger);

    expect(screen.getByText('Add new server')).toBeInTheDocument();
  });

  it('asks for a new server, closes the dropdown and focuses the trigger', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    fireEvent.click(trigger);
    const entry = screen.getByRole('button', { name: 'Add new server' });
    entry.focus();
    fireEvent.click(entry);

    expect(onAddServerMock).toHaveBeenCalledTimes(1);
    expect(setActiveServerIdMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('displays "No servers found" when search filter matches nothing', () => {
    render(<ServerSelector onAddServer={onAddServerMock} />);

    const trigger = screen.getByRole('button', { name: /select dayz server instance/i });
    fireEvent.click(trigger);

    const searchInput = screen.getByPlaceholderText('Filter servers...');
    fireEvent.change(searchInput, { target: { value: 'Nonexistent Server XYZ' } });

    expect(screen.getByText('No servers found')).toBeInTheDocument();
  });

  it('renders loading skeleton when activeServer is not loaded yet', () => {
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [],
      activeServer: null,
      activeServerId: null,
      setActiveServerId: setActiveServerIdMock,
      isLoading: true,
      error: null,
    });

    const { container } = render(<ServerSelector onAddServer={onAddServerMock} />);
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('renders "No server registered" when there are no servers', () => {
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [],
      activeServer: null,
      activeServerId: null,
      setActiveServerId: setActiveServerIdMock,
      isLoading: false,
      error: null,
    });

    render(<ServerSelector onAddServer={onAddServerMock} />);
    expect(screen.getByText('No server registered')).toBeInTheDocument();
  });

  it('renders "Could not load servers" instead of "No server registered" when the list failed to load', () => {
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [],
      activeServer: null,
      activeServerId: null,
      setActiveServerId: setActiveServerIdMock,
      isLoading: false,
      error: new Error('network down'),
    });

    render(<ServerSelector onAddServer={onAddServerMock} />);
    expect(screen.getByText('Could not load servers')).toBeInTheDocument();
    expect(screen.queryByText('No server registered')).not.toBeInTheDocument();
  });
});

describe('ServerSelector automatic start problem (DSM-00418)', () => {
  it('shows that Aegis gave up on the active server', () => {
    const server: ServerSummaryDto = {
      id: '44444444-4444-4444-4444-444444444444',
      name: 'DayZ Deathmatch',
      status: 'failed',
      gamePort: 2602,
      queryPort: 27019,
      rconPort: 2313,
      isDefault: false,
      lastExit: null,
      autoStartProblem: { reason: 'gave_up', at: '2026-12-20T10:00:00.000Z' },
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
    };
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [server],
      activeServer: server,
      activeServerId: server.id,
      setActiveServerId: vi.fn(),
      isLoading: false,
      error: null,
    });

    render(<ServerSelector onAddServer={vi.fn()} />);

    expect(screen.getAllByText(/Gave up restarting/).length).toBeGreaterThan(0);
  });
});
