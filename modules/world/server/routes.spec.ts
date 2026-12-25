import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createModuleTestApp, type ModuleTestApp } from '@aegis/module-api/server/testing';

import {
  mapLandmarksResponseSchema,
  mapPackImportResponseSchema,
  mapPackListResponseSchema,
  serverLootMapResponseSchema,
  serverTacticalMapResponseSchema,
} from '../contracts';
import { manifest } from '../manifest';

import { buildPackZip } from './__fixtures__/map-pack-zip';
import { MapPackService } from './map-pack.service';
import { WorldLootService } from './world-loot.service';
import { WorldTacticalService } from './world-tactical.service';
import * as part from '.';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_SERVER_ID = '22222222-2222-4222-a222-222222222222';
const MISSING_SERVER_ID = '99999999-9999-4999-a999-999999999999';
const ZIP = 'application/zip';
const MAPS = '/api/v1/modules/world/maps';
const world = (id: string, kind: string) => `/api/v1/servers/${id}/modules/world/${kind}`;

describe('World module routes', () => {
  let kit: ModuleTestApp;
  let admin: string;
  let setup: string;

  beforeAll(async () => {
    kit = await createModuleTestApp({ manifest, part });
    const installPath = path.join(kit.dataDir, 'install');
    const mission = path.join(installPath, 'mpmissions', 'dayzOffline.testmap');
    mkdirSync(path.join(installPath, 'profiles'), { recursive: true });
    mkdirSync(mission, { recursive: true });
    writeFileSync(
      path.join(mission, 'cfgeventspawns.xml'),
      '<e><event name="StaticTrain"><pos x="500" z="600"/></event></e>',
    );
    kit.addServer(SERVER_ID, installPath);
    kit.addServer(OTHER_SERVER_ID, installPath);
    admin = kit.authHeader('admin').authorization;
    setup = kit.authHeader('setup').authorization;
  });

  afterAll(() => kit.close());

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    token?: string,
    extra: { payload?: Buffer | string; contentType?: string } = {},
  ) =>
    kit.app.inject({
      method,
      url,
      payload: extra.payload,
      headers: {
        ...(token ? { authorization: token } : {}),
        ...(extra.contentType ? { 'content-type': extra.contentType } : {}),
      },
    });

  const errorOf = (response: { json: () => unknown }) =>
    (response.json() as { errorCode: string }).errorCode;

  const importPack = (token = admin) =>
    call('POST', `${MAPS}/import`, token, { payload: buildPackZip(), contentType: ZIP });

  const routes: [string, 'GET' | 'POST' | 'DELETE', string][] = [
    ['list', 'GET', MAPS],
    ['import', 'POST', `${MAPS}/import`],
    ['delete', 'DELETE', `${MAPS}/testmap`],
    ['landmarks', 'GET', `${MAPS}/testmap/landmarks`],
    ['tile', 'GET', `${MAPS}/testmap/tiles/sat/0/0_0`],
    ['tactical', 'GET', world(SERVER_ID, 'tactical')],
    ['loot', 'GET', world(SERVER_ID, 'loot')],
  ];

  it.each(routes)('%s requires a session', async (_name, method, url) => {
    const response = await call(method, url, undefined, {
      payload: Buffer.alloc(1),
      contentType: ZIP,
    });
    expect(response.statusCode).toBe(401);
  });

  it.each(routes)('%s refuses a non-admin role with 403', async (_name, method, url) => {
    const response = await call(method, url, setup, { payload: Buffer.alloc(1), contentType: ZIP });
    expect(response.statusCode).toBe(403);
    expect(errorOf(response)).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
  });

  it('imports a zip, lists it, serves landmarks and tiles, then deletes it', async () => {
    const imported = await importPack();
    expect(imported.statusCode).toBe(201);
    const body = mapPackImportResponseSchema.parse(imported.json());
    expect(body).toMatchObject({ landmarksCount: 0, tilesCount: 1 });
    expect(body.map.generatedAt).toBeDefined();

    const list = await call('GET', MAPS, admin);
    expect(list.statusCode).toBe(200);
    expect(mapPackListResponseSchema.parse(list.json()).maps.map(m => m.id)).toEqual(['testmap']);

    const landmarks = await call('GET', `${MAPS}/testmap/landmarks`, admin);
    expect(landmarks.statusCode).toBe(200);
    expect(mapLandmarksResponseSchema.parse(landmarks.json())).toEqual({
      mapId: 'testmap',
      landmarks: [],
    });

    const tile = await call('GET', `${MAPS}/testmap/tiles/sat/0/0_0`, admin);
    expect(tile.statusCode).toBe(200);
    expect(tile.headers['content-type']).toBe('image/webp');
    expect(tile.headers['cache-control']).toBe('private, max-age=86400');
    expect(tile.rawPayload).toEqual(Buffer.from([0x52, 0x49, 0x46, 0x46]));

    const removed = await call('DELETE', `${MAPS}/testmap`, admin);
    expect(removed.statusCode).toBe(204);
    expect(removed.body).toBe('');
    expect((await call('GET', MAPS, admin)).json()).toEqual({ maps: [] });
  });

  it('accepts application/octet-stream as an import content type', async () => {
    const response = await call('POST', `${MAPS}/import`, admin, {
      payload: buildPackZip(),
      contentType: 'application/octet-stream',
    });
    expect(response.statusCode).toBe(201);
    await call('DELETE', `${MAPS}/testmap`, admin);
  });

  it.each([
    ['an empty body', Buffer.alloc(0)],
    ['bytes that are not a zip', Buffer.from('not a zip file')],
  ])('answers 400 MAP_PACK_INVALID for %s', async (_label, payload) => {
    const response = await call('POST', `${MAPS}/import`, admin, {
      payload,
      contentType: ZIP,
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('MAP_PACK_INVALID');
  });

  it('answers 400 MAP_PACK_INVALID when the import body is not binary', async () => {
    const response = await call('POST', `${MAPS}/import`, admin, {
      payload: '{"a":1}',
      contentType: 'application/json',
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('MAP_PACK_INVALID');
  });

  it('keeps the binary body parser out of other routes', async () => {
    // A zip body is treated like any other unregistered content type outside the map routes.
    const zipElsewhere = await call('POST', '/api/v1/servers', admin, {
      payload: buildPackZip(),
      contentType: ZIP,
    });
    const unknownElsewhere = await call('POST', '/api/v1/servers', admin, {
      payload: buildPackZip(),
      contentType: 'application/x-unregistered',
    });
    expect(zipElsewhere.statusCode).toBe(unknownElsewhere.statusCode);
    expect(zipElsewhere.statusCode).not.toBe(201);

    const jsonElsewhere = await call('POST', '/api/v1/servers', admin, {
      payload: '{}',
      contentType: 'application/json',
    });
    expect(jsonElsewhere.statusCode).toBe(400);
    expect(errorOf(jsonElsewhere)).toBe('VALIDATION_FAILED');
  });

  it('answers 404 MAP_PACK_NOT_FOUND for a missing pack and for unsafe or reserved ids', async () => {
    for (const url of [`${MAPS}/absent`, `${MAPS}/con`, `${MAPS}/UPPER`, `${MAPS}/..%2Fx`]) {
      const del = await call('DELETE', url, admin);
      expect(del.statusCode, `DELETE ${url}`).toBe(404);
      expect(errorOf(del)).toBe('MAP_PACK_NOT_FOUND');

      const landmarks = await call('GET', `${url}/landmarks`, admin);
      expect(landmarks.statusCode, `GET ${url}/landmarks`).toBe(404);
      expect(errorOf(landmarks)).toBe('MAP_PACK_NOT_FOUND');
    }
  });

  it.each([
    ['a missing tile', `${MAPS}/testmap/tiles/sat/0/9_9`],
    ['an unknown layer', `${MAPS}/testmap/tiles/ghost/0/0_0`],
    ['a reserved layer name', `${MAPS}/testmap/tiles/con/0/0_0`],
    ['a zoom above 10', `${MAPS}/testmap/tiles/sat/11/0_0`],
    ['a non-numeric zoom', `${MAPS}/testmap/tiles/sat/a/0_0`],
    ['a malformed x_y', `${MAPS}/testmap/tiles/sat/0/00000_0`],
    ['a negative coordinate', `${MAPS}/testmap/tiles/sat/0/-1_0`],
    ['a reserved pack id', `${MAPS}/nul/tiles/sat/0/0_0`],
    ['a webp suffix', `${MAPS}/testmap/tiles/sat/0/0_0.webp`],
  ])('answers 404 MAP_TILE_NOT_FOUND for %s', async (_label, url) => {
    await importPack();
    try {
      const response = await call('GET', url, admin);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response)).toBe('MAP_TILE_NOT_FOUND');
    } finally {
      await call('DELETE', `${MAPS}/testmap`, admin);
    }
  });

  it('answers 500 for an unexpected failure instead of leaking its message', async () => {
    const spy = vi.spyOn(MapPackService.prototype, 'deletePack').mockImplementation(() => {
      throw new Error('disk exploded at C:\\secret');
    });
    try {
      const response = await call('DELETE', `${MAPS}/testmap`, admin);
      expect(response.statusCode).toBe(500);
      expect(errorOf(response)).toBe('INTERNAL_SERVER_ERROR');
      expect(response.body).not.toContain('secret');
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    ['tactical', () => vi.spyOn(WorldTacticalService.prototype, 'getServerTacticalState')],
    ['loot', () => vi.spyOn(WorldLootService.prototype, 'getServerLootData')],
  ])('answers 500 on %s without leaking the failure', async (kind, fail) => {
    const spy = fail().mockImplementation(() => {
      throw new Error('disk exploded at C:\\secret');
    });
    try {
      const response = await call('GET', world(SERVER_ID, kind), admin);
      expect(response.statusCode).toBe(500);
      expect(errorOf(response)).toBe('INTERNAL_SERVER_ERROR');
      expect(response.body).not.toContain('secret');
    } finally {
      spy.mockRestore();
    }
  });

  it('serves the tactical state of a stopped server with its vanilla overlays', async () => {
    const response = await call('GET', world(SERVER_ID, 'tactical'), admin);
    expect(response.statusCode).toBe(200);
    const body = serverTacticalMapResponseSchema.parse(response.json());
    expect(body).toMatchObject({ serverId: SERVER_ID, worldName: 'testmap', source: 'none' });
    expect(body.overlays.map(l => l.id)).toEqual(['vanilla-world-events']);
  });

  it('serves loot data with only the mission folder name', async () => {
    const response = await call('GET', world(SERVER_ID, 'loot'), admin);
    expect(response.statusCode).toBe(200);
    expect(serverLootMapResponseSchema.parse(response.json()).missionPath).toBe(
      'dayzOffline.testmap',
    );
  });

  it.each(['tactical', 'loot'])('rejects a malformed server id on %s with 400', async kind => {
    const response = await call('GET', world('not-a-uuid', kind), admin);
    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('VALIDATION_FAILED');
  });

  it.each(['tactical', 'loot'])(
    'answers 404 SERVER_NOT_FOUND on %s for an unknown server',
    async kind => {
      const response = await call('GET', world(MISSING_SERVER_ID, kind), admin);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response)).toBe('SERVER_NOT_FOUND');
    },
  );

  it('keeps packs in <dataDir>/maps and serves one already there without an import', async () => {
    const tiles = path.join(kit.dataDir, 'maps', 'oldmap', 'tiles', 'sat', '0', '0');
    mkdirSync(tiles, { recursive: true });
    writeFileSync(path.join(tiles, '0.webp'), 'old tile');
    writeFileSync(
      path.join(kit.dataDir, 'maps', 'oldmap', 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'oldmap',
        displayName: 'Old Map',
        worldNames: ['oldmap'],
        worldSizeMeters: 1000,
        tileSize: 256,
        minZoom: 0,
        maxZoom: 0,
        layers: [{ id: 'sat', label: 'Satellite' }],
      }),
    );

    const list = await call('GET', MAPS, admin);
    const tile = await call('GET', `${MAPS}/oldmap/tiles/sat/0/0_0`, admin);

    expect(mapPackListResponseSchema.parse(list.json()).maps.map(m => m.id)).toEqual(['oldmap']);
    expect(tile.body).toBe('old tile');
    expect(existsSync(path.join(kit.dataDir, 'modules', 'world'))).toBe(false);
    await call('DELETE', `${MAPS}/oldmap`, admin);
  });

  it('replaces a pack imported again under the same id', async () => {
    await importPack();
    const again = await importPack();

    expect(again.statusCode).toBe(201);
    expect((await call('GET', MAPS, admin)).json().maps).toHaveLength(1);
    await call('DELETE', `${MAPS}/testmap`, admin);
  });

  // Only the declared length is over the limit: a size check answers before the body is read,
  // and an accepted size fails later on the mismatch with the short payload.
  const declare = (bytes: number) =>
    kit.app.inject({
      method: 'POST',
      url: `${MAPS}/import`,
      payload: buildPackZip(),
      headers: { authorization: admin, 'content-type': ZIP, 'content-length': String(bytes) },
    });

  it('refuses a body one byte over 250 MB, and stores nothing', async () => {
    const response = await declare(250 * 1024 * 1024 + 1);

    // The core error handler answers a body limit (413) as 500, as before the move.
    expect(response.statusCode).toBe(500);
    expect(errorOf(response)).toBe('INTERNAL_SERVER_ERROR');
    expect((await call('GET', MAPS, admin)).json()).toEqual({ maps: [] });
  });

  it('does not refuse a body of exactly 250 MB for its size', async () => {
    const response = await declare(250 * 1024 * 1024);

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe('Request body size did not match Content-Length');
  });

  it.each([
    '/api/v1/maps',
    `/api/v1/servers/${SERVER_ID}/world/tactical`,
    `/api/v1/servers/${SERVER_ID}/world/loot`,
  ])('no longer answers the old path %s', async url => {
    expect((await call('GET', url, admin)).statusCode).toBe(404);
  });

  it('answers 404 MODULE_UNAVAILABLE only for the server where the module is Off', async () => {
    const setState = (state: string) =>
      call('PUT', `/api/v1/servers/${SERVER_ID}/modules/world`, admin, {
        payload: JSON.stringify({ state }),
        contentType: 'application/json',
      });
    await setState('off');
    try {
      for (const kind of ['tactical', 'loot']) {
        const off = await call('GET', world(SERVER_ID, kind), admin);
        expect(off.statusCode).toBe(404);
        expect(errorOf(off)).toBe('MODULE_UNAVAILABLE');
        expect((await call('GET', world(OTHER_SERVER_ID, kind), admin)).statusCode).toBe(200);
      }
      expect((await call('GET', MAPS, admin)).statusCode).toBe(200);
    } finally {
      await setState('auto');
    }
    expect((await call('GET', world(SERVER_ID, 'tactical'), admin)).statusCode).toBe(200);
  });
});
