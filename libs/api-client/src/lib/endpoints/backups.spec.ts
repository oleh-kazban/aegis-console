import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpClient } from '../http-client';

import { createBackupsEndpoint } from './backups';

const serverId = '11111111-1111-4111-a111-111111111111';
const url = `https://test-server/api/v1/servers/${serverId}/backups`;
const endpoint = createBackupsEndpoint(new HttpClient({ baseUrl: 'https://test-server' }));

const respond = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

describe('Backups Endpoint', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists the backups of a server', async () => {
    const fetchSpy = respond(200, { backups: [] });

    await expect(endpoint.list(serverId)).resolves.toEqual({ backups: [] });
    expect(fetchSpy).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'GET' }));
  });

  it('deletes backups by id', async () => {
    const fetchSpy = respond(200, { deleted: 1 });
    const id = 'backup-20261223-101500-123Z.zip';

    await expect(endpoint.remove(serverId, [id])).resolves.toEqual({ deleted: 1 });
    expect(fetchSpy).toHaveBeenCalledWith(
      `${url}/delete`,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ ids: [id] }) }),
    );
  });

  const id = 'backup-20261223-101500-123Z.zip';
  it.each([
    [
      'server_restore',
      `${url}/${id}/restore`,
      'CONFIRM_RESTORE',
      () => endpoint.restore(serverId, id),
    ],
    [
      'server_wipe',
      `https://test-server/api/v1/servers/${serverId}/wipe`,
      'CONFIRM_WIPE',
      () => endpoint.wipe(serverId),
    ],
  ])('starts a %s with its keyword', async (kind, target, confirm, call) => {
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      kind,
      serverId,
      label: 'x',
      state: 'running',
      progress: { percent: 0, phase: 'starting' },
      message: null,
      errorCode: null,
      startedAt: '2026-12-23T10:00:00.000Z',
      finishedAt: null,
    };
    const fetchSpy = respond(202, { task });

    await expect(call()).resolves.toMatchObject({ task: { kind } });
    expect(fetchSpy).toHaveBeenCalledWith(
      target,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ confirm }) }),
    );
  });

  it('starts a backup and returns its task', async () => {
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      kind: 'server_backup',
      serverId,
      label: 'Backup',
      state: 'running',
      progress: { percent: 0, phase: 'scanning' },
      message: null,
      errorCode: null,
      startedAt: '2026-12-23T10:00:00.000Z',
      finishedAt: null,
    };
    const fetchSpy = respond(202, { task });

    await expect(endpoint.create(serverId)).resolves.toMatchObject({ task: { id: task.id } });
    expect(fetchSpy).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'POST' }));
  });
});
