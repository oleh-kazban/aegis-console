import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpClient } from '../http-client';

import { createServersEndpoint } from './servers';

const SAMPLE_FILE = {
  name: 'DayZServer_x64_2026-11-17_10-00-00.RPT',
  size: 120,
  modifiedAt: '2026-11-17T10:00:00.000Z',
};

describe('servers log endpoints (DSM-00117)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists log files and fetches latest or specific historical tail', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ kind: 'rpt', files: [SAMPLE_FILE], activeFile: SAMPLE_FILE.name }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            kind: 'rpt',
            file: SAMPLE_FILE,
            lines: ['boot'],
            offset: 5,
            truncated: false,
            firstLineNumber: 1,
            totalLines: 1,
            live: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));

    const files = await servers.listLogFiles('srv-1', 'rpt');
    expect(files.activeFile).toBe(SAMPLE_FILE.name);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.local/api/v1/servers/srv-1/logs/rpt/files',
      expect.objectContaining({ method: 'GET' }),
    );

    const tail = await servers.getLog('srv-1', 'rpt', { file: SAMPLE_FILE.name });
    expect(tail.lines).toEqual(['boot']);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `https://api.local/api/v1/servers/srv-1/logs/rpt?file=${encodeURIComponent(SAMPLE_FILE.name)}`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('serializes search parameters, downloads blobs with Content-Disposition filename, and builds stream URLs', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            kind: 'script',
            file: SAMPLE_FILE,
            matches: [
              { lineNumber: 10, line: 'SCRIPT (E): boom', severity: 'error', isMatch: true },
            ],
            matchCount: 1,
            truncated: false,
            scannedBytes: 512,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response('raw log text\n', {
          status: 200,
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'content-disposition': 'attachment; filename="script_2026.log"',
          },
        }),
      );

    const client = new HttpClient({ baseUrl: 'https://api.local' });
    client.setToken('access-token');
    const servers = createServersEndpoint(client);

    const search = await servers.searchLog('srv-1', 'script', {
      file: 'script_2026.log',
      q: 'boom',
      mode: 'regex',
      caseSensitive: true,
      severity: 'error',
      context: 2,
      limit: 100,
    });
    expect(search.matchCount).toBe(1);
    const searchUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(searchUrl).toContain('/api/v1/servers/srv-1/logs/script/search?');
    expect(searchUrl).toContain('q=boom');
    expect(searchUrl).toContain('mode=regex');
    expect(searchUrl).toContain('caseSensitive=true');
    expect(searchUrl).toContain('severity=error');
    expect(searchUrl).toContain('context=2');
    expect(searchUrl).toContain('limit=100');

    const download = await servers.downloadLog('srv-1', 'script', { file: 'script_2026.log' });
    expect(download.fileName).toBe('script_2026.log');
    expect(await download.blob.text()).toBe('raw log text\n');

    expect(
      servers.getLogStreamUrl('srv-1', 'adm', { ticket: 't-1', file: 'server.ADM', from: 42 }),
    ).toBe(
      'https://api.local/api/v1/servers/srv-1/logs/adm/stream?ticket=t-1&file=server.ADM&from=42',
    );
  });

  it('fetches deduplicated log summary and diagnostics', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          kind: 'rpt',
          file: SAMPLE_FILE,
          errorCount: 3,
          warningCount: 1,
          issues: [],
          diagnostics: [],
          truncated: false,
          scannedBytes: 120,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));
    const summary = await servers.getLogSummary('srv-1', 'rpt', { file: SAMPLE_FILE.name });

    expect(summary.errorCount).toBe(3);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://api.local/api/v1/servers/srv-1/logs/rpt/summary?file=${encodeURIComponent(SAMPLE_FILE.name)}`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('fetches structured ADM events with type and player filters', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          file: SAMPLE_FILE,
          events: [],
          truncated: false,
          scannedBytes: 64,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));
    const result = await servers.getAdmEvents('srv-1', { types: 'kill,hit', player: 'alice' });

    expect(result.events).toEqual([]);
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('/api/v1/servers/srv-1/logs/adm/events?');
    expect(url).toContain('types=kill%2Chit');
    expect(url).toContain('player=alice');
  });

  it('downloads a redacted incident snapshot blob', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('=== Incident ===\n', {
        status: 200,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'content-disposition': 'attachment; filename="incident-main.txt"',
        },
      }),
    );

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));
    const res = await servers.downloadIncidentSnapshot('srv-1');
    expect(res.fileName).toBe('incident-main.txt');
    expect(await res.blob.text()).toBe('=== Incident ===\n');
  });

  it('falls back to a default file name when the download has no Content-Disposition', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('x', { status: 200 }));

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));
    const res = await servers.downloadIncidentSnapshot('srv-1');

    expect(res.fileName).toBe('incident-snapshot.txt');
  });

  it('fetches and clears log monitor alerts', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ alerts: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ alerts: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));
    expect((await servers.getLogAlerts('srv-1')).alerts).toEqual([]);
    expect((await servers.clearLogAlerts('srv-1')).alerts).toEqual([]);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.local/api/v1/servers/srv-1/logs/alerts',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://api.local/api/v1/servers/srv-1/logs/alerts',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
