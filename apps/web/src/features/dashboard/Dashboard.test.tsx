import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import { useActiveServer } from '@aegis/web/core';

import { AuthContext } from '../auth/auth.context';

import { Dashboard } from './Dashboard';

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: vi.fn(),
  };
});

vi.mock('../server-settings', () => ({
  CreateServerModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="create-server-modal" /> : null,
}));

vi.mock('./ServerHero', () => ({
  ServerHero: ({ server }: { server: ServerSummaryDto }) => <div>hero of {server.name}</div>,
}));

vi.mock('./PlayersKpiCard', () => ({
  PlayersKpiCard: ({ server }: { server: ServerSummaryDto }) => <div>players of {server.name}</div>,
}));

vi.mock('./TelemetryKpiCards', () => ({
  TelemetryKpiCards: ({ server }: { server: ServerSummaryDto }) => (
    <div>telemetry of {server.name}</div>
  ),
}));

vi.mock('./LogAlertsPanel', () => ({
  LogAlertsPanel: ({ server }: { server: ServerSummaryDto }) => (
    <div>log alerts of {server.name}</div>
  ),
}));

describe('Dashboard Component', () => {
  const mockAuthContext = {
    user: {
      id: 'usr-456',
      username: 'admin',
      email: 'admin@dayz.local',
      role: 'admin' as const,
    },
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
    adoptSession: vi.fn(),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders zero-state onboarding banner when no servers are registered and opens modal', () => {
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [],
      activeServer: null,
      activeServerId: null,
      setActiveServerId: vi.fn(),
      isLoading: false,
      error: null,
    });

    render(
      <AuthContext.Provider value={mockAuthContext}>
        <Dashboard />
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
    expect(screen.getByTestId('zero-state-banner')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'No DayZ Servers Registered' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByText(/Session User ID/i)).not.toBeInTheDocument();
    expect(screen.queryByText('usr-456')).not.toBeInTheDocument();

    const addBtn = screen.getByRole('button', { name: /add dayz server/i });
    expect(addBtn).toBeInTheDocument();
    fireEvent.click(addBtn);
    expect(screen.getByTestId('create-server-modal')).toBeInTheDocument();
  });

  it('greets the user and shows the active server when servers exist', () => {
    const mockServer: ServerSummaryDto = {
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
    };

    vi.mocked(useActiveServer).mockReturnValue({
      servers: [mockServer],
      activeServer: mockServer,
      activeServerId: mockServer.id,
      setActiveServerId: vi.fn(),
      isLoading: false,
      error: null,
    });

    render(
      <AuthContext.Provider value={mockAuthContext}>
        <Dashboard />
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
    expect(screen.getByText('admin')).toBeInTheDocument();
    expect(screen.getByText('hero of DayZ Chernarus')).toBeInTheDocument();
    expect(screen.getByText('players of DayZ Chernarus')).toBeInTheDocument();
    expect(screen.queryByText('usr-456')).not.toBeInTheDocument();
    expect(screen.queryByTestId('zero-state-banner')).not.toBeInTheDocument();

    const headerAddBtn = screen.getByRole('button', { name: /add dayz server/i });
    fireEvent.click(headerAddBtn);
    expect(screen.getByTestId('create-server-modal')).toBeInTheDocument();
  });
});
