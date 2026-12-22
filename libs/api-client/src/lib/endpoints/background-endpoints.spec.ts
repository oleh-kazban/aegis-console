import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpClient } from '../http-client';

import { createModsEndpoint } from './mods';
import { createServersEndpoint } from './servers';
import { createSteamEndpoint } from './steam';
import { createTasksEndpoint } from './tasks';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const MOD_ID = '22222222-2222-4222-8222-222222222222';

describe('background task endpoints', () => {
  let client: HttpClient;
  let post: ReturnType<typeof vi.spyOn>;
  let get: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    client = new HttpClient({ baseUrl: 'https://test-server' });
    post = vi.spyOn(client, 'post').mockResolvedValue(undefined as never);
    get = vi.spyOn(client, 'get').mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('tasks', () => {
    it('lists tasks from /api/v1/tasks', async () => {
      await createTasksEndpoint(client).list();

      expect(get.mock.calls[0][0]).toBe('/api/v1/tasks');
    });

    it('cancels a task with an encoded id', async () => {
      await createTasksEndpoint(client).cancel('a/b c');

      expect(post.mock.calls[0][0]).toBe('/api/v1/tasks/a%2Fb%20c/cancel');
    });
  });

  describe('mods', () => {
    const mods = () => createModsEndpoint(client);

    it('posts a single mod download', async () => {
      await mods().download(SERVER_ID, MOD_ID);

      expect(post.mock.calls[0][0]).toBe(`/api/v1/servers/${SERVER_ID}/mods/${MOD_ID}/download`);
    });

    it('sends an empty body for a batch download without a dto', async () => {
      await mods().downloadBatch(SERVER_ID);

      expect(post.mock.calls[0][0]).toBe(`/api/v1/servers/${SERVER_ID}/mods/download-batch`);
      expect(post.mock.calls[0][2]).toEqual({});
    });

    it('forwards the dto for a batch download', async () => {
      const dto = { scope: 'selected' as const, modIds: [MOD_ID] };
      await mods().downloadBatch(SERVER_ID, dto);

      expect(post.mock.calls[0][2]).toBe(dto);
    });

    it('sends an empty body for verify without a dto', async () => {
      await mods().verify(SERVER_ID);

      expect(post.mock.calls[0][0]).toBe(`/api/v1/servers/${SERVER_ID}/mods/verify`);
      expect(post.mock.calls[0][2]).toEqual({});
    });

    it('forwards the dto for verify', async () => {
      const dto = { modId: MOD_ID };
      await mods().verify(SERVER_ID, dto);

      expect(post.mock.calls[0][2]).toBe(dto);
    });
  });

  describe('servers update', () => {
    const servers = () => createServersEndpoint(client);

    it('requests update status without a refresh flag by default', async () => {
      await servers().getUpdateStatus(SERVER_ID);

      expect(get.mock.calls[0][0]).toBe(`/api/v1/servers/${SERVER_ID}/update-status`);
      expect(get.mock.calls[0][2]).toMatchObject({ timeoutMs: 120_000 });
    });

    it('adds refresh=true when asked and passes the abort signal', async () => {
      const signal = new AbortController().signal;
      await servers().getUpdateStatus(SERVER_ID, { refresh: true, signal });

      expect(get.mock.calls[0][0]).toBe(`/api/v1/servers/${SERVER_ID}/update-status?refresh=true`);
      expect(get.mock.calls[0][2]).toMatchObject({ signal });
    });

    it('posts the update mode', async () => {
      await servers().triggerUpdate(SERVER_ID, { mode: 'verify' });

      expect(post.mock.calls[0][0]).toBe(`/api/v1/servers/${SERVER_ID}/update`);
      expect(post.mock.calls[0][2]).toEqual({ mode: 'verify' });
    });
  });

  describe('steam health', () => {
    const steam = () => createSteamEndpoint(client);

    it('reads health', async () => {
      await steam().getHealth();

      expect(get.mock.calls[0][0]).toBe('/api/v1/settings/steam/health');
    });

    it('posts detect with the default limit', async () => {
      await steam().detectSteamCmd();

      expect(post.mock.calls[0][0]).toBe('/api/v1/settings/steam/detect');
      expect(post.mock.calls[0]).toHaveLength(2);
    });

    it('posts install with a 120 second limit', async () => {
      await steam().installSteamCmd();

      expect(post.mock.calls[0][0]).toBe('/api/v1/settings/steam/install');
      expect(post.mock.calls[0].at(-1)).toEqual({ timeoutMs: 120_000 });
    });
  });
});
