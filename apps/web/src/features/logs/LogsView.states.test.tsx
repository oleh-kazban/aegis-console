import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';

import { LogsView } from './LogsView';

const navigateMock = vi.fn();
let mockSearch: { serverId?: string; file?: string } = {};
let mockServers: ServerSummaryDto[] = [];

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
  useSearch: () => mockSearch,
}));

vi.mock('../../core/logs/useServerLogStream', () => ({
  useServerLogStream: () => ({ status: 'live' }),
}));

vi.mock('../server-settings', () => ({
  CreateServerModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <button type="button" onClick={onClose}>
        close create modal
      </button>
    ) : null,
}));

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: () => ({
    activeServer: mockServers[0] ?? null,
    activeServerId: mockServers[0]?.id ?? null,
    servers: mockServers,
    isLoading: false,
    error: null,
    setActiveServerId: vi.fn(),
  }),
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
const NEW_RPT = { name: 'new.RPT', size: 1, modifiedAt: '2026-11-17T12:00:00.000Z' };
const OLD_RPT = { name: 'old.RPT', size: 1, modifiedAt: '2026-11-16T12:00:00.000Z' };

const renderView = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LogsView kind="rpt" />
    </QueryClientProvider>,
  );

describe('LogsView states (AC-1)', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    mockSearch = {};
    mockServers = [server];
    vi.spyOn(apiClient.servers, 'listLogFiles').mockResolvedValue({
      kind: 'rpt',
      files: [NEW_RPT, OLD_RPT],
      activeFile: NEW_RPT.name,
    });
    vi.spyOn(apiClient.servers, 'getLog').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      lines: ['12:00:00 started'],
      offset: 5,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 1,
      live: false,
    });
    vi.spyOn(apiClient.servers, 'getLogSummary').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      errorCount: 0,
      warningCount: 0,
      issues: [],
      diagnostics: [],
      truncated: false,
      scannedBytes: 1,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('switches the tab without a serverId in the address', async () => {
    renderView();
    await screen.findByText('12:00:00 started');

    fireEvent.click(screen.getByRole('tab', { name: 'ADM' }));

    expect(navigateMock).toHaveBeenCalledWith({ to: '/logs/adm', search: {} });
  });

  it('puts the chosen historical file into the address and drops it for the newest file', async () => {
    mockSearch = { serverId: server.id, file: OLD_RPT.name };
    renderView();
    await screen.findByText('12:00:00 started');

    fireEvent.click(screen.getByRole('combobox', { name: 'Log file' }));
    fireEvent.click(screen.getByRole('option', { name: /new\.RPT/ }));

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/logs/rpt',
      search: { serverId: server.id },
      replace: true,
    });

    fireEvent.click(screen.getByRole('combobox', { name: 'Log file' }));
    fireEvent.click(screen.getByRole('option', { name: /old\.RPT/ }));

    expect(navigateMock).toHaveBeenLastCalledWith({
      to: '/logs/rpt',
      search: { serverId: server.id, file: OLD_RPT.name },
      replace: true,
    });
  });

  it('offers to add a server when none exists and closes the dialog again', () => {
    mockServers = [];
    renderView();

    fireEvent.click(screen.getByRole('button', { name: /add dayz server/i }));
    fireEvent.click(screen.getByRole('button', { name: 'close create modal' }));

    expect(screen.queryByRole('button', { name: 'close create modal' })).not.toBeInTheDocument();
  });
});
