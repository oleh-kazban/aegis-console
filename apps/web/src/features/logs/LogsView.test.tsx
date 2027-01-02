import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';

import { LogsView } from './LogsView';

const navigateMock = vi.fn();
let mockSearch: { serverId?: string; file?: string } = {};

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
  useSearch: () => mockSearch,
  Link: ({
    to,
    hash,
    search,
    children,
    title,
  }: {
    to: string;
    hash?: string;
    search?: Record<string, string>;
    children: ReactNode;
    title?: string;
  }) => (
    <a href={`${to}?${new URLSearchParams(search)}#${hash}`} title={title}>
      {children}
    </a>
  ),
}));

const activeServer: ServerSummaryDto = {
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

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => ({
      activeServer,
      activeServerId: activeServer.id,
      servers: [activeServer],
      isLoading: false,
      error: null,
      setActiveServerId: vi.fn(),
    }),
  };
});

const streamMock = vi.fn().mockReturnValue({ status: 'live' });
vi.mock('../../core/logs/useServerLogStream', () => ({
  useServerLogStream: (opts: unknown) => streamMock(opts),
}));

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

function renderLogs(kind: 'rpt' | 'adm' | 'script' | 'crash' = 'rpt') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <LogsView kind={kind} />
    </QueryClientProvider>,
  );
}

describe('LogsView (DSM-00117)', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    streamMock.mockClear();
    mockSearch = { serverId: activeServer.id };

    vi.spyOn(apiClient.servers, 'listLogFiles').mockResolvedValue({
      kind: 'rpt',
      files: [NEW_RPT, OLD_RPT],
      activeFile: NEW_RPT.name,
    });
    vi.spyOn(apiClient.servers, 'getLog').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      lines: ['12:00:00 Server started', '12:00:01 Mission read'],
      offset: 44,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 2,
      live: true,
    });
    vi.spyOn(apiClient.servers, 'getLogSummary').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      errorCount: 0,
      warningCount: 0,
      issues: [],
      diagnostics: [],
      truncated: false,
      scannedBytes: 44,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps keyboard focus on the tabs when a tab change remounts the view', () => {
    const first = renderLogs('rpt');
    const rpt = screen.getByRole('tab', { selected: true });
    rpt.focus();
    fireEvent.keyDown(rpt, { key: 'ArrowRight' });
    first.unmount();

    renderLogs('adm');

    expect(screen.getByRole('tab', { selected: true })).toHaveFocus();
  });

  it('does not take focus later after the selected tab is clicked again', () => {
    const first = renderLogs('rpt');
    const rpt = screen.getByRole('tab', { selected: true });
    rpt.focus();
    fireEvent.click(rpt);
    first.unmount();

    renderLogs('adm');

    expect(document.body).toHaveFocus();
  });

  it('does not take focus when the view opens without a tab change from the keyboard', () => {
    renderLogs('adm');

    expect(document.body).toHaveFocus();
  });

  const storage = (hot: number, archives: number) => {
    const empty = { fileCount: 0, totalBytes: 0 };
    return {
      categories: {
        rpt: empty,
        adm: empty,
        script: empty,
        crash: empty,
        error: empty,
        warning: empty,
        info: empty,
        console: empty,
        dump: empty,
      },
      hot: { fileCount: hot, totalBytes: 1024 },
      archives: { fileCount: archives, totalBytes: 1024 },
      totalBytes: 2048,
      scannedAt: '2026-12-17T00:00:00.000Z',
    };
  };

  it.each([
    [3, 2, /^5 files · 2(\.0)? KB$/],
    [1, 0, /^1 file · /],
  ])(
    'shows a storage badge for %i hot and %i archive files that links to /maintenance (DSM-00388)',
    async (hot, archives, label) => {
      vi.spyOn(apiClient.servers, 'getLogStorage').mockResolvedValue(storage(hot, archives));
      renderLogs();

      const badge = await screen.findByRole('link', { name: label });
      expect(badge).toHaveAttribute(
        'href',
        `/maintenance?serverId=${activeServer.id}#log-retention`,
      );
    },
  );

  it('links the badge without a serverId when the URL has none', async () => {
    mockSearch = {};
    vi.spyOn(apiClient.servers, 'getLogStorage').mockResolvedValue(storage(1, 1));
    renderLogs();

    expect(await screen.findByRole('link', { name: /2 files/ })).toHaveAttribute(
      'href',
      '/maintenance?#log-retention',
    );
  });

  it('shows no storage badge when storage cannot be loaded', async () => {
    const storageSpy = vi
      .spyOn(apiClient.servers, 'getLogStorage')
      .mockRejectedValue(new Error('offline'));
    renderLogs();

    await screen.findByText('12:00:00 Server started');
    expect(storageSpy).toHaveBeenCalled();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders all four tabs, loads the tail, and switches tabs preserving serverId', async () => {
    renderLogs('rpt');

    expect(screen.getByRole('tab', { name: 'RPT' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'ADM' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Script' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Crash' })).toBeInTheDocument();

    expect(await screen.findByText('12:00:00 Server started')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Crash' }));
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/logs/crash',
      search: { serverId: activeServer.id },
    });
  });

  it('runs server-side search, renders matches, shows invalid regex errors, and clears back to live tail', async () => {
    const searchSpy = vi.spyOn(apiClient.servers, 'searchLog').mockResolvedValueOnce({
      kind: 'rpt',
      file: NEW_RPT,
      matches: [
        { lineNumber: 42, line: '12:01:00 ERROR: mod failed', severity: 'error', isMatch: true },
      ],
      matchCount: 1,
      truncated: false,
      scannedBytes: 1024,
    });

    renderLogs('rpt');
    await screen.findByText('12:00:00 Server started');

    const input = screen.getByPlaceholderText('Search entire file…');
    fireEvent.change(input, { target: { value: 'mod failed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith(
        activeServer.id,
        'rpt',
        expect.objectContaining({ file: NEW_RPT.name, q: 'mod failed', mode: 'text' }),
        expect.any(Object),
      );
    });
    expect(await screen.findByText(/1 match/i)).toBeInTheDocument();

    // Clear search returns to live tail
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByText('12:00:00 Server started')).toBeInTheDocument();

    // Invalid regex displays inline notice
    searchSpy.mockRejectedValueOnce(
      new ApiError('Invalid regex', 400, { errorCode: 'SERVER_LOG_SEARCH_REGEX_INVALID' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use regular expression' }));
    fireEvent.change(input, { target: { value: '[bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(
      await screen.findByText(
        'Invalid regular expression. Check the pattern syntax and try again.',
      ),
    ).toBeInTheDocument();
  });

  it('labels a mission load failure in the diagnostics banner', async () => {
    vi.spyOn(apiClient.servers, 'getLogSummary').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      errorCount: 1,
      warningCount: 0,
      issues: [],
      diagnostics: [
        {
          code: 'mission_load_failed',
          severity: 'error',
          lineNumber: 2,
          line: 'Mission script has no main function, player connect will stay disabled!',
          searchHint: 'Mission script has no main function',
        },
      ],
      truncated: false,
      scannedBytes: 2048,
    });

    renderLogs('rpt');

    expect(await screen.findByText('The mission failed to load')).toBeInTheDocument();
  });

  it('triggers file download for the currently selected log file', async () => {
    const downloadSpy = vi.spyOn(apiClient.servers, 'downloadLog').mockResolvedValue({
      blob: new Blob(['log content']),
      fileName: NEW_RPT.name,
    });
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    renderLogs('rpt');
    await screen.findByText('12:00:00 Server started');

    fireEvent.click(screen.getByRole('button', { name: 'Download' }));

    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledWith(activeServer.id, 'rpt', { file: NEW_RPT.name });
    });
    expect(createUrlSpy).toHaveBeenCalled();
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock');
  });

  it('shows diagnostics banner and expandable issues summary drawer that filters via server-side search', async () => {
    vi.spyOn(apiClient.servers, 'getLogSummary').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      errorCount: 5,
      warningCount: 1,
      issues: [
        {
          fingerprint: 'error:NULL pointer',
          severity: 'error',
          sample: 'SCRIPT (E): NULL pointer to instance',
          frame: 'scripts/4_world/playerbase.c:42',
          searchHint: 'NULL pointer to instance',
          count: 5,
          firstLineNumber: 10,
          lastLineNumber: 90,
          firstSeen: '12:00:10',
          lastSeen: '12:05:10',
        },
      ],
      diagnostics: [
        {
          code: 'script_compile_error',
          severity: 'error',
          lineNumber: 12,
          line: 'Can\'t compile "World" script module!',
          searchHint: 'Can\'t compile "World" script module',
        },
      ],
      truncated: false,
      scannedBytes: 2048,
    });
    const searchSpy = vi.spyOn(apiClient.servers, 'searchLog').mockResolvedValue({
      kind: 'rpt',
      file: NEW_RPT,
      matches: [
        {
          lineNumber: 10,
          line: 'SCRIPT (E): NULL pointer to instance',
          severity: 'error',
          isMatch: true,
        },
      ],
      matchCount: 1,
      truncated: false,
      scannedBytes: 2048,
    });

    renderLogs('rpt');
    expect(await screen.findByText('Enforce script compile failure')).toBeInTheDocument();

    // Expand issues summary drawer and click Filter on the grouped issue
    fireEvent.click(screen.getByRole('button', { name: /issues summary/i }));
    expect(screen.getByText('scripts/4_world/playerbase.c:42')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith(
        activeServer.id,
        'rpt',
        expect.objectContaining({ q: 'NULL pointer to instance', severity: 'error' }),
        expect.any(Object),
      );
    });
  });

  it('switches the ADM tab to Structured events and cross-links players to /players', async () => {
    const admFile = {
      name: 'DayZServer_x64_2026-11-17.ADM',
      size: 512,
      modifiedAt: '2026-11-17T12:00:00.000Z',
    };
    vi.spyOn(apiClient.servers, 'listLogFiles').mockResolvedValue({
      kind: 'adm',
      files: [admFile],
      activeFile: admFile.name,
    });
    vi.spyOn(apiClient.servers, 'getLog').mockResolvedValue({
      kind: 'adm',
      file: admFile,
      lines: ['19:00:01 | Player "Alice" is connected (id=uidA=)'],
      offset: 50,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 1,
      live: true,
    });
    vi.spyOn(apiClient.servers, 'getAdmEvents').mockResolvedValue({
      file: admFile,
      events: [
        {
          lineNumber: 3,
          timestamp: '19:02:00',
          type: 'kill',
          player: { name: 'Alice', uid: 'uidA=', coords: { x: 1, y: 2, z: 3 } },
          otherPlayer: { name: 'Bob', uid: 'uidB=', coords: { x: 4, y: 5, z: 6 } },
          subject: null,
          weapon: 'M4A1',
          damage: null,
          zone: null,
          distance: 50,
          message: null,
          raw: 'raw',
        },
      ],
      truncated: false,
      scannedBytes: 512,
    });

    renderLogs('adm');
    await screen.findByText('19:00:01 | Player "Alice" is connected (id=uidA=)');

    fireEvent.click(screen.getByRole('button', { name: 'Structured events' }));
    expect(await screen.findByText(/Bob · M4A1 · 50 m/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Alice' }));
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/players',
      search: { serverId: activeServer.id },
    });
  });

  it('exports a redacted incident snapshot from the toolbar', async () => {
    const exportSpy = vi.spyOn(apiClient.servers, 'downloadIncidentSnapshot').mockResolvedValue({
      blob: new Blob(['=== Incident ===']),
      fileName: 'incident-chernarus.txt',
    });
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:incident');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    renderLogs('rpt');
    await screen.findByText('12:00:00 Server started');

    fireEvent.click(screen.getByRole('button', { name: 'Export incident' }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(activeServer.id);
    });
    expect(createUrlSpy).toHaveBeenCalled();
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:incident');
  });
});
