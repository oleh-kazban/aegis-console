import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpClient } from '../http-client';

import { createMapsEndpoint } from './maps';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const MANIFEST = {
  schemaVersion: 1,
  id: 'testmap',
  displayName: 'Test Map',
  worldNames: ['testmap'],
  worldSizeMeters: 1000,
  tileSize: 256,
  minZoom: 0,
  maxZoom: 1,
  layers: [{ id: 'sat', label: 'Satellite' }],
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setup(response: Response) {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
  const maps = createMapsEndpoint(new HttpClient({ baseUrl: 'https://api.local' }));
  const call = () => ({
    url: String(fetchMock.mock.calls[0][0]),
    init: fetchMock.mock.calls[0][1],
  });
  return { maps, fetchMock, call };
}

describe('Maps endpoint (libs/api-client)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('list GETs /api/v1/maps', async () => {
    const { maps, call } = setup(json({ maps: [MANIFEST] }));
    const result = await maps.list();
    expect(result.maps[0].id).toBe('testmap');
    expect(call().url).toBe('https://api.local/api/v1/maps');
    expect(call().init?.method).toBe('GET');
  });

  it('importPack POSTs the zip bytes as application/zip', async () => {
    const { maps, call } = setup(json({ map: MANIFEST, landmarksCount: 0, tilesCount: 1 }, 201));
    const bytes = new Uint8Array([80, 75]);
    const result = await maps.importPack(bytes);
    expect(result.tilesCount).toBe(1);
    expect(call().url).toBe('https://api.local/api/v1/maps/import');
    expect(call().init?.method).toBe('POST');
    expect(call().init?.body).toBe(bytes);
    expect(new Headers(call().init?.headers).get('content-type')).toBe('application/zip');
  });

  it('remove DELETEs the encoded pack id and accepts an empty 204', async () => {
    const { maps, call } = setup(new Response(null, { status: 204 }));
    await expect(maps.remove('a/b')).resolves.toBeUndefined();
    expect(call().url).toBe('https://api.local/api/v1/maps/a%2Fb');
    expect(call().init?.method).toBe('DELETE');
  });

  it('getLandmarks GETs the landmarks of a pack', async () => {
    const { maps, call } = setup(json({ mapId: 'testmap', landmarks: [] }));
    expect(await maps.getLandmarks('testmap')).toEqual({ mapId: 'testmap', landmarks: [] });
    expect(call().url).toBe('https://api.local/api/v1/maps/testmap/landmarks');
  });

  it('getTileBlob builds the URL from a string tile key', async () => {
    const { maps, call } = setup(new Response('tile', { status: 200 }));
    const { blob } = await maps.getTileBlob('testmap', 'sat', 2, '3_4');
    expect(await blob.text()).toBe('tile');
    expect(call().url).toBe('https://api.local/api/v1/maps/testmap/tiles/sat/2/3_4');
  });

  it('getTileBlob builds the URL from an object tile with a revision and forwards the signal', async () => {
    const { maps, call, fetchMock } = setup(new Response('tile', { status: 200 }));
    const controller = new AbortController();
    let abortedDuringFetch = false;
    fetchMock.mockImplementation(async (_url, init) => {
      controller.abort();
      abortedDuringFetch = init?.signal?.aborted === true;
      return new Response('tile', { status: 200 });
    });
    await maps.getTileBlob('testmap', 'sat', 2, {
      x: 3,
      y: 4,
      revision: '2026-01-01T00:00:00.000Z',
      signal: controller.signal,
    });
    expect(call().url).toBe(
      'https://api.local/api/v1/maps/testmap/tiles/sat/2/3_4?v=2026-01-01T00%3A00%3A00.000Z',
    );
    expect(abortedDuringFetch).toBe(true);
  });

  it('getServerTactical GETs the per-server tactical route', async () => {
    const { maps, call } = setup(
      json({
        serverId: SERVER_ID,
        worldName: null,
        matchedMapId: null,
        source: 'none',
        updatedAt: null,
        players: [],
        events: [],
      }),
    );
    const result = await maps.getServerTactical(SERVER_ID);
    expect(result.source).toBe('none');
    expect(call().url).toBe(`https://api.local/api/v1/servers/${SERVER_ID}/world/tactical`);
  });

  it('getServerLoot GETs the per-server loot route', async () => {
    const { maps, call } = setup(
      json({
        serverId: SERVER_ID,
        worldName: null,
        matchedMapId: null,
        missionPath: null,
        categories: [],
        usages: [],
        tiers: [],
        items: [],
        spawnPoints: [],
        zones: [],
        diagnostics: { typesFilesCount: 0, buildingsCount: 0, zeroSpawnItems: 0 },
      }),
    );
    const result = await maps.getServerLoot(SERVER_ID);
    expect(result.diagnostics.buildingsCount).toBe(0);
    expect(call().url).toBe(`https://api.local/api/v1/servers/${SERVER_ID}/world/loot`);
  });
});
