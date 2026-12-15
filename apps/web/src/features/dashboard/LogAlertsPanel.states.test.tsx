import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerLogAlertDto, ServerSummaryDto } from '@aegis/api-contracts';

import { LogAlertsPanel } from './LogAlertsPanel';

const navigateMock = vi.fn();

const notifySuccessMock = vi.fn();
const notifyApiErrorMock = vi.fn();
vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  notifySuccess: (code: string) => notifySuccessMock(code),
  notifyApiError: (error: unknown) => notifyApiErrorMock(error),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}));

const server: ServerSummaryDto = {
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

const alert = (overrides: Partial<ServerLogAlertDto>): ServerLogAlertDto => ({
  id: 'a',
  serverId: server.id,
  serverName: server.name,
  kind: 'rpt',
  file: 'x.RPT',
  alertKind: 'diagnostic',
  severity: 'error',
  diagnosticCode: null,
  message: 'message',
  searchHint: 'hint',
  count: 1,
  at: '2026-11-17T12:00:00.000Z',
  ...overrides,
});

function renderPanel(alerts: ServerLogAlertDto[]) {
  vi.spyOn(apiClient.servers, 'getLogAlerts').mockResolvedValue({ alerts });
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LogAlertsPanel server={server} />
    </QueryClientProvider>,
  );
}

describe('LogAlertsPanel states (AC-5)', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    notifySuccessMock.mockReset();
    notifyApiErrorMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows an error storm with its count and a warning summary when no alert is an error', async () => {
    renderPanel([alert({ alertKind: 'error_storm', severity: 'warning', count: 77 })]);

    expect(await screen.findByText('Error storm (77 errors)')).toBeInTheDocument();
    expect(screen.getByText('1 warning')).toBeInTheDocument();
  });

  it('shows the error summary when at least one alert is an error', async () => {
    renderPanel([alert({ id: 'w', severity: 'warning' }), alert({ id: 'e', severity: 'error' })]);

    expect(await screen.findByText('2 errors')).toBeInTheDocument();
  });

  it('lists at most five alerts', async () => {
    renderPanel(Array.from({ length: 8 }, (_, i) => alert({ id: `a-${i}`, message: `msg ${i}` })));

    expect(await screen.findByText('msg 0')).toBeInTheDocument();
    expect(screen.getByText('msg 4')).toBeInTheDocument();
    expect(screen.queryByText('msg 5')).not.toBeInTheDocument();
  });

  it('opens the RPT log of the server from the panel button', async () => {
    renderPanel([]);
    await screen.findByText('Engine, script, and crash logs have no active fault signals.');

    fireEvent.click(screen.getByRole('button', { name: 'Inspect in logs' }));

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/logs/rpt',
      search: { serverId: server.id },
    });
  });

  it('shows the success notification when the alerts are cleared', async () => {
    vi.spyOn(apiClient.servers, 'clearLogAlerts').mockResolvedValue({ alerts: [] });
    renderPanel([alert({})]);

    fireEvent.click(await screen.findByRole('button', { name: 'Clear alerts' }));

    await waitFor(() => expect(notifySuccessMock).toHaveBeenCalledWith('LOG_ALERTS_CLEARED'));
    expect(notifyApiErrorMock).not.toHaveBeenCalled();
  });

  it('shows the error notification when clearing fails and keeps the alerts', async () => {
    const failure = new Error('nope');
    vi.spyOn(apiClient.servers, 'clearLogAlerts').mockRejectedValue(failure);
    renderPanel([alert({ message: 'still here' })]);

    fireEvent.click(await screen.findByRole('button', { name: 'Clear alerts' }));

    await waitFor(() => expect(notifyApiErrorMock).toHaveBeenCalledWith(failure));
    expect(notifySuccessMock).not.toHaveBeenCalled();
    expect(screen.getByText('still here')).toBeInTheDocument();
  });
});
