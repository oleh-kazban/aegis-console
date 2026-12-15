import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import type { UseServerLogStreamOptions } from '../../core/logs/useServerLogStream';

import { LogsPanel } from './LogsPanel';

vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: vi.fn(),
}));

let streamOptions: UseServerLogStreamOptions | undefined;
let streamStatus: 'live' | 'reconnecting' | 'connecting' | 'idle' = 'live';
vi.mock('../../core/logs/useServerLogStream', () => ({
  useServerLogStream: (opts: UseServerLogStreamOptions) => {
    streamOptions = opts;
    return { status: streamStatus };
  },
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

const NEW_RPT = {
  name: 'DayZServer_x64_2026-11-17_12-00-00.RPT',
  size: 2048,
  modifiedAt: '2026-11-17T12:00:00.000Z',
};
const OLD_RPT = {
  name: 'DayZServer_x64_2026-11-16_10-00-00.RPT',
  size: 4096,
  modifiedAt: '2026-11-16T10:00:00.000Z',
};

const onSelectFile = vi.fn();

function renderPanel(props: { selectedFile?: string; live?: boolean } = {}) {
  vi.spyOn(apiClient.servers, 'getLog').mockResolvedValue({
    kind: 'rpt',
    file: props.selectedFile === OLD_RPT.name ? OLD_RPT : NEW_RPT,
    lines: ['12:00:00 Server started'],
    offset: 24,
    truncated: false,
    firstLineNumber: 1,
    totalLines: 1,
    live: props.live ?? true,
  });
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LogsPanel
        server={server}
        kind="rpt"
        selectedFile={props.selectedFile}
        onSelectFile={onSelectFile}
      />
    </QueryClientProvider>,
  );
}

describe('LogsPanel (AC-1, AC-2)', () => {
  beforeEach(() => {
    streamOptions = undefined;
    streamStatus = 'live';
    onSelectFile.mockReset();
    vi.mocked(showToast).mockReset();
    vi.spyOn(apiClient.servers, 'listLogFiles').mockResolvedValue({
      kind: 'rpt',
      files: [NEW_RPT, OLD_RPT],
      activeFile: NEW_RPT.name,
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

  it.each([
    ['live', 'Live'],
    ['reconnecting', 'Reconnecting…'],
    ['connecting', 'Connecting…'],
  ] as const)('shows the %s stream state on a live tail', async (status, label) => {
    streamStatus = status;

    renderPanel();

    expect(await screen.findByText('12:00:00 Server started')).toBeInTheDocument();
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  });

  it('marks an older file as historical and a finished live-less tail as stopped', async () => {
    const { unmount } = renderPanel({ selectedFile: OLD_RPT.name, live: false });
    await screen.findByText('12:00:00 Server started');
    expect(screen.getByText('Historical')).toBeInTheDocument();
    unmount();

    renderPanel({ live: false });
    await screen.findByText('12:00:00 Server started');
    expect(screen.getByText('Stopped')).toBeInTheDocument();
  });

  it('appends streamed lines to the tail with continuing numbers', async () => {
    renderPanel();
    await screen.findByText('12:00:00 Server started');

    act(() =>
      streamOptions?.onLines({ file: NEW_RPT.name, lines: ['12:00:05 later'], offset: 40 }),
    );

    expect(await screen.findByText('12:00:05 later')).toBeInTheDocument();
    expect(screen.getByText('12:00:00 Server started')).toBeInTheDocument();
  });

  it('adds a separator for a restart rollover and reloads the file list', async () => {
    renderPanel();
    await screen.findByText('12:00:00 Server started');
    const listSpy = vi.mocked(apiClient.servers.listLogFiles);
    const before = listSpy.mock.calls.length;

    act(() =>
      streamOptions?.onRotated?.({
        previousFile: NEW_RPT.name,
        file: { name: 'DayZServer_x64_new.RPT', size: 1, modifiedAt: '2026-11-17T13:00:00.000Z' },
      }),
    );
    act(() =>
      streamOptions?.onLines({ file: 'DayZServer_x64_new.RPT', lines: ['boot'], offset: 5 }),
    );

    expect(await screen.findByText('— Switched to DayZServer_x64_new.RPT —')).toBeInTheDocument();
    expect(screen.getByText('boot')).toBeInTheDocument();
    await waitFor(() => expect(listSpy.mock.calls.length).toBeGreaterThan(before));
  });

  it('reloads the files, the tail and the summary on refresh', async () => {
    renderPanel();
    await screen.findByText('12:00:00 Server started');
    const files = vi.mocked(apiClient.servers.listLogFiles).mock.calls.length;
    const tails = vi.mocked(apiClient.servers.getLog).mock.calls.length;
    const summaries = vi.mocked(apiClient.servers.getLogSummary).mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    await waitFor(() => {
      expect(vi.mocked(apiClient.servers.listLogFiles).mock.calls).toHaveLength(files + 1);
      expect(vi.mocked(apiClient.servers.getLog).mock.calls).toHaveLength(tails + 1);
      expect(vi.mocked(apiClient.servers.getLogSummary).mock.calls).toHaveLength(summaries + 1);
    });
  });

  it('refreshes the search too while a search is active', async () => {
    const search = vi.spyOn(apiClient.servers, 'searchLog').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      matches: [],
      matchCount: 0,
      truncated: false,
      scannedBytes: 1,
    });
    renderPanel();
    await screen.findByText('12:00:00 Server started');
    fireEvent.change(screen.getByPlaceholderText('Search entire file…'), {
      target: { value: 'boom' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    await screen.findByText('0 matches');

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  });

  it('passes the severity, case and context options to the server-side search', async () => {
    const search = vi.spyOn(apiClient.servers, 'searchLog').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      matches: [],
      matchCount: 0,
      truncated: false,
      scannedBytes: 1,
    });
    renderPanel();
    await screen.findByText('12:00:00 Server started');

    fireEvent.click(screen.getByRole('button', { name: 'Match case' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show ±2 context lines' }));
    fireEvent.click(screen.getByRole('button', { name: 'Warnings' }));

    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith(
        server.id,
        'rpt',
        expect.objectContaining({ caseSensitive: true, context: 2, severity: 'warning' }),
        expect.any(Object),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show ±2 context lines' }));
    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith(
        server.id,
        'rpt',
        expect.objectContaining({ context: 0 }),
        expect.any(Object),
      ),
    );
  });

  it('shows a red toast when the download or the incident export fails', async () => {
    vi.spyOn(apiClient.servers, 'downloadLog').mockRejectedValue(new Error('x'));
    vi.spyOn(apiClient.servers, 'downloadIncidentSnapshot').mockRejectedValue(new Error('x'));
    renderPanel();
    await screen.findByText('12:00:00 Server started');

    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({
        type: 'danger',
        title: 'Could not download the log file.',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Export incident' }));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({
        type: 'danger',
        title: 'Could not export the incident snapshot.',
      }),
    );
  });

  it('shows the load failure notice when the tail cannot be read', async () => {
    vi.spyOn(apiClient.servers, 'getLog').mockRejectedValue(new Error('x'));
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <LogsPanel
          server={server}
          kind="rpt"
          selectedFile={undefined}
          onSelectFile={onSelectFile}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Could not load log')).toBeInTheDocument();
  });

  it('selects a historical file, and the newest file as the default (no file)', async () => {
    renderPanel({ selectedFile: OLD_RPT.name, live: false });
    await screen.findByText('12:00:00 Server started');

    fireEvent.click(screen.getByRole('combobox', { name: 'Log file' }));
    fireEvent.click(screen.getByRole('option', { name: new RegExp(NEW_RPT.name) }));

    expect(onSelectFile).toHaveBeenCalledWith(undefined);

    fireEvent.click(screen.getByRole('combobox', { name: 'Log file' }));
    fireEvent.click(screen.getByRole('option', { name: new RegExp(OLD_RPT.name) }));

    expect(onSelectFile).toHaveBeenLastCalledWith(OLD_RPT.name);
  });

  it('switches the ADM tab between the raw log and structured events', async () => {
    const admFile = { name: 'DayZServer_x64.ADM', size: 5, modifiedAt: '2026-11-17T12:00:00.000Z' };
    vi.spyOn(apiClient.servers, 'listLogFiles').mockResolvedValue({
      kind: 'adm',
      files: [admFile],
      activeFile: admFile.name,
    });
    vi.spyOn(apiClient.servers, 'getLog').mockResolvedValue({
      kind: 'adm',
      file: admFile,
      lines: ['19:00:01 | raw adm line'],
      offset: 5,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 1,
      live: true,
    });
    const events = vi.spyOn(apiClient.servers, 'getAdmEvents').mockResolvedValue({
      file: admFile,
      events: [],
      truncated: false,
      scannedBytes: 1,
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <LogsPanel
          server={server}
          kind="adm"
          selectedFile={undefined}
          onSelectFile={onSelectFile}
        />
      </QueryClientProvider>,
    );
    await screen.findByText('19:00:01 | raw adm line');

    fireEvent.click(screen.getByRole('button', { name: 'Structured events' }));
    await waitFor(() => expect(events).toHaveBeenCalled());
    expect(screen.queryByText('19:00:01 | raw adm line')).not.toBeInTheDocument();
    expect(streamOptions?.enabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Raw log' }));
    expect(await screen.findByText('19:00:01 | raw adm line')).toBeInTheDocument();
  });
});
