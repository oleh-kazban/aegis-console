import { afterEach, describe, expect, it, vi } from 'vitest';

import { LOG_RETENTION_DEFAULTS } from '@aegis/api-contracts';

import { HttpClient } from '../http-client';

import { createServersEndpoint } from './servers';

const SAMPLE_POLICY = {
  ...LOG_RETENTION_DEFAULTS,
  enabled: true,
  lastRunAt: null,
  lastRunSummary: null,
  updatedAt: '2026-12-17T00:00:00.000Z',
};

describe('servers log retention & archive endpoints (DSM-00382)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches storage inventory, reads and updates retention policy, previews and runs cleanup', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            categories: {
              rpt: { fileCount: 2, totalBytes: 1000 },
              adm: { fileCount: 1, totalBytes: 500 },
              script: { fileCount: 1, totalBytes: 250 },
              crash: { fileCount: 0, totalBytes: 0 },
              error: { fileCount: 0, totalBytes: 0 },
              warning: { fileCount: 0, totalBytes: 0 },
              info: { fileCount: 0, totalBytes: 0 },
              console: { fileCount: 0, totalBytes: 0 },
              dump: { fileCount: 1, totalBytes: 50_000_000 },
            },
            hot: { fileCount: 5, totalBytes: 50_001_750 },
            archives: { fileCount: 1, totalBytes: 20_000 },
            totalBytes: 50_021_750,
            scannedAt: '2026-12-17T00:00:00.000Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(SAMPLE_POLICY), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(SAMPLE_POLICY), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            serverStopped: true,
            logsToArchiveCount: 3,
            logsToArchiveBytes: 1500,
            logsToDeleteCount: 0,
            logsToDeleteBytes: 0,
            dumpsToDeleteCount: 0,
            dumpsToDeleteBytes: 0,
            archivesToDeleteCount: 0,
            archivesToDeleteBytes: 0,
            estimatedReclaimableBytes: 1350,
            skippedActiveFiles: 0,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            trigger: 'manual',
            completedAt: '2026-12-17T00:01:00.000Z',
            archivedFiles: 3,
            archivesCreated: 1,
            deletedLogs: 3,
            deletedDumps: 0,
            deletedArchives: 0,
            reclaimedBytes: 1350,
            skippedActiveFiles: 0,
            errors: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));

    const storage = await servers.getLogStorage('srv-1');
    expect(storage.hot.fileCount).toBe(5);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.local/api/v1/servers/srv-1/logs/storage',
      expect.objectContaining({ method: 'GET' }),
    );

    const policy = await servers.getLogRetention('srv-1');
    expect(policy.enabled).toBe(true);

    const updated = await servers.updateLogRetention('srv-1', {
      ...LOG_RETENTION_DEFAULTS,
      enabled: true,
    });
    expect(updated.hotRetentionDays).toBe(7);
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'https://api.local/api/v1/servers/srv-1/logs/retention',
      expect.objectContaining({ method: 'PUT' }),
    );

    const preview = await servers.previewLogCleanup('srv-1', {
      ...LOG_RETENTION_DEFAULTS,
      enabled: true,
    });
    expect(preview.logsToArchiveCount).toBe(3);

    const summary = await servers.runLogCleanup('srv-1');
    expect(summary.archivedFiles).toBe(3);
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      'https://api.local/api/v1/servers/srv-1/logs/cleanup',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('lists, downloads, and deletes historical log archives', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            archives: [
              {
                fileName: 'logs-2026-12-16.zip',
                date: '2026-12-16',
                sizeBytes: 20_000,
                fileCount: 3,
                createdAt: '2026-12-17T00:00:00.000Z',
              },
            ],
            totalBytes: 20_000,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          status: 200,
          headers: {
            'content-type': 'application/zip',
            'content-disposition': 'attachment; filename="logs-2026-12-16.zip"',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ deleted: true, fileName: 'logs-2026-12-16.zip' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));

    const list = await servers.listLogArchives('srv-1');
    expect(list.archives[0]?.fileName).toBe('logs-2026-12-16.zip');

    const downloaded = await servers.downloadLogArchive('srv-1', 'logs-2026-12-16.zip');
    expect(downloaded.fileName).toBe('logs-2026-12-16.zip');
    expect(downloaded.blob.size).toBe(4);

    const deleted = await servers.deleteLogArchive('srv-1', 'logs-2026-12-16.zip');
    expect(deleted).toEqual({ deleted: true, fileName: 'logs-2026-12-16.zip' });
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'https://api.local/api/v1/servers/srv-1/logs/archives/logs-2026-12-16.zip',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('restores an archive with a POST to its restore route', async () => {
    const result = {
      fileName: 'logs-2026-12-16.zip',
      restoredFiles: 2,
      skippedExisting: 1,
      restoredBytes: 10,
      restoredFolders: ['install'],
      errors: [],
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(result), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));

    await expect(servers.restoreLogArchive('srv-1', 'logs-2026-12-16.zip')).resolves.toEqual(
      result,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.local/api/v1/servers/srv-1/logs/archives/logs-2026-12-16.zip/restore',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
