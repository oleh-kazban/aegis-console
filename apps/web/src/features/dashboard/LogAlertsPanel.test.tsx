import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';

import { LogAlertsPanel } from './LogAlertsPanel';

const navigateMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}));

const sampleServer: ServerSummaryDto = {
  id: '55555555-5555-4555-a555-555555555555',
  name: 'Chernarus Main',
  status: 'running',
  gamePort: 2302,
  queryPort: 27016,
  rconPort: 2306,
  isDefault: true,
  lastExit: null,
  createdAt: '2026-11-17T10:00:00.000Z',
  updatedAt: '2026-11-17T10:00:00.000Z',
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LogAlertsPanel server={sampleServer} />
    </QueryClientProvider>,
  );
}

describe('LogAlertsPanel (Tier 3)', () => {
  beforeEach(() => {
    navigateMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows healthy state when there are no recent alerts', async () => {
    vi.spyOn(apiClient.servers, 'getLogAlerts').mockResolvedValue({ alerts: [] });

    renderPanel();

    expect(
      await screen.findByText('Engine, script, and crash logs have no active fault signals.'),
    ).toBeInTheDocument();
  });

  it('labels a mission load failure alert', async () => {
    vi.spyOn(apiClient.servers, 'getLogAlerts').mockResolvedValue({
      alerts: [
        {
          id: 'alert-2',
          serverId: sampleServer.id,
          serverName: sampleServer.name,
          kind: 'script',
          file: 'script_2026-11-17.log',
          alertKind: 'diagnostic',
          severity: 'error',
          diagnosticCode: 'mission_load_failed',
          message: "Can't compile mission init script'!",
          searchHint: "Can't compile mission init script",
          count: 1,
          at: '2026-11-17T12:00:00.000Z',
        },
      ],
    });

    renderPanel();

    expect(await screen.findByText('The mission failed to load')).toBeInTheDocument();
  });

  it('renders alerts, navigates to the exact log file on Inspect, and clears alerts', async () => {
    vi.spyOn(apiClient.servers, 'getLogAlerts').mockResolvedValue({
      alerts: [
        {
          id: 'alert-1',
          serverId: sampleServer.id,
          serverName: sampleServer.name,
          kind: 'script',
          file: 'script_2026-11-17.log',
          alertKind: 'diagnostic',
          severity: 'error',
          diagnosticCode: 'script_compile_error',
          message: 'Can\'t compile "World" script module!',
          searchHint: 'Can\'t compile "World" script module',
          count: 1,
          at: '2026-11-17T12:00:00.000Z',
        },
      ],
    });
    const clearSpy = vi.spyOn(apiClient.servers, 'clearLogAlerts').mockResolvedValue({
      alerts: [],
    });

    renderPanel();

    expect(await screen.findByText('Enforce script compile failure')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Inspect' }));
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/logs/script',
      search: { serverId: sampleServer.id, file: 'script_2026-11-17.log' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear alerts' }));
    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalledWith(sampleServer.id);
    });
    expect(
      await screen.findByText('Engine, script, and crash logs have no active fault signals.'),
    ).toBeInTheDocument();
  });
});
