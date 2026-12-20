import type { FastifyInstance } from 'fastify';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  apiErrorResponseSchema,
  mapLandmarksResponseSchema,
  mapPackImportResponseSchema,
  mapPackListResponseSchema,
  serverLootMapResponseSchema,
  serverTacticalMapResponseSchema,
} from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { buildPackZip } from '../services/world/__fixtures__/map-pack-zip';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const MISSING_SERVER_ID = '99999999-9999-4999-a999-999999999999';
const ZIP = 'application/zip';

describe('World routes (/api/v1/maps and /api/v1/servers/:id/world)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let dataDir: string;
  let admin: string;
  let setup: string;

  beforeAll(async () => {
    dataDir = mkdtempSync(path.join(tmpdir(), 'aegis-world-routes-'));
    const installPath = path.join(dataDir, 'install');
    mkdirSync(path.join(installPath, 'profiles'), { recursive: true });
    mkdirSync(path.join(installPath, 'mpmissions', 'dayzOffline.testmap'), { recursive: true });
    writeFileSync(
      path.join(installPath, 'mpmissions', 'dayzOffline.testmap', 'cfgeventspawns.xml'),
      '<e><event name="StaticTrain"><pos x="500" z="600"/></event></e>',
    );

    dbInstance = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: dataDir,
      }),
      db: dbInstance,
      skipLifecycleReconcile: true,
    });
    await app.ready();
    admin = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    setup = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;

    const now = new Date();
    dbInstance.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'World',
        status: 'stopped',
        installPath,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.testmap',
        gamePort: 2302,
        queryPort: 27016,
        processPid: null,
        processStartToken: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  const call = (
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    token?: string,
    extra: { payload?: Buffer | string; contentType?: string } = {},
  ) =>
    app.inject({
      method,
      url,
      payload: extra.payload,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(extra.contentType ? { 'content-type': extra.contentType } : {}),
      },
    });

  const errorOf = (response: { json: () => unknown }) =>
    apiErrorResponseSchema.parse(response.json()).errorCode;

  const importPack = (token = admin) =>
    call('POST', '/api/v1/maps/import', token, { payload: buildPackZip(), contentType: ZIP });

  const routes: [string, 'GET' | 'POST' | 'DELETE', string][] = [
    ['list', 'GET', '/api/v1/maps'],
    ['import', 'POST', '/api/v1/maps/import'],
    ['delete', 'DELETE', '/api/v1/maps/testmap'],
    ['landmarks', 'GET', '/api/v1/maps/testmap/landmarks'],
    ['tile', 'GET', '/api/v1/maps/testmap/tiles/sat/0/0_0'],
    ['tactical', 'GET', `/api/v1/servers/${SERVER_ID}/world/tactical`],
    ['loot', 'GET', `/api/v1/servers/${SERVER_ID}/world/loot`],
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

    const list = await call('GET', '/api/v1/maps', admin);
    expect(list.statusCode).toBe(200);
    expect(mapPackListResponseSchema.parse(list.json()).maps.map(m => m.id)).toEqual(['testmap']);

    const landmarks = await call('GET', '/api/v1/maps/testmap/landmarks', admin);
    expect(landmarks.statusCode).toBe(200);
    expect(mapLandmarksResponseSchema.parse(landmarks.json())).toEqual({
      mapId: 'testmap',
      landmarks: [],
    });

    const tile = await call('GET', '/api/v1/maps/testmap/tiles/sat/0/0_0', admin);
    expect(tile.statusCode).toBe(200);
    expect(tile.headers['content-type']).toBe('image/webp');
    expect(tile.headers['cache-control']).toBe('private, max-age=86400');
    expect(tile.rawPayload).toEqual(Buffer.from([0x52, 0x49, 0x46, 0x46]));

    const removed = await call('DELETE', '/api/v1/maps/testmap', admin);
    expect(removed.statusCode).toBe(204);
    expect(removed.body).toBe('');
    expect((await call('GET', '/api/v1/maps', admin)).json()).toEqual({ maps: [] });
  });

  it('accepts application/octet-stream as an import content type', async () => {
    const response = await call('POST', '/api/v1/maps/import', admin, {
      payload: buildPackZip(),
      contentType: 'application/octet-stream',
    });
    expect(response.statusCode).toBe(201);
    await call('DELETE', '/api/v1/maps/testmap', admin);
  });

  it.each([
    ['an empty body', Buffer.alloc(0)],
    ['bytes that are not a zip', Buffer.from('not a zip file')],
  ])('answers 400 MAP_PACK_INVALID for %s', async (_label, payload) => {
    const response = await call('POST', '/api/v1/maps/import', admin, {
      payload,
      contentType: ZIP,
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('MAP_PACK_INVALID');
  });

  it('answers 400 MAP_PACK_INVALID when the import body is not binary', async () => {
    const response = await call('POST', '/api/v1/maps/import', admin, {
      payload: '{"a":1}',
      contentType: 'application/json',
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('MAP_PACK_INVALID');
  });

  it('keeps the binary body parser out of other routes', async () => {
    // A zip body is treated like any other unregistered content type outside /api/v1/maps.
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
    for (const url of [
      '/api/v1/maps/absent',
      '/api/v1/maps/con',
      '/api/v1/maps/UPPER',
      '/api/v1/maps/..%2Fx',
    ]) {
      const del = await call('DELETE', url, admin);
      expect(del.statusCode, `DELETE ${url}`).toBe(404);
      expect(errorOf(del)).toBe('MAP_PACK_NOT_FOUND');

      const landmarks = await call('GET', `${url}/landmarks`, admin);
      expect(landmarks.statusCode, `GET ${url}/landmarks`).toBe(404);
      expect(errorOf(landmarks)).toBe('MAP_PACK_NOT_FOUND');
    }
  });

  it.each([
    ['a missing tile', '/api/v1/maps/testmap/tiles/sat/0/9_9'],
    ['an unknown layer', '/api/v1/maps/testmap/tiles/ghost/0/0_0'],
    ['a reserved layer name', '/api/v1/maps/testmap/tiles/con/0/0_0'],
    ['a zoom above 10', '/api/v1/maps/testmap/tiles/sat/11/0_0'],
    ['a non-numeric zoom', '/api/v1/maps/testmap/tiles/sat/a/0_0'],
    ['a malformed x_y', '/api/v1/maps/testmap/tiles/sat/0/00000_0'],
    ['a negative coordinate', '/api/v1/maps/testmap/tiles/sat/0/-1_0'],
    ['a reserved pack id', '/api/v1/maps/nul/tiles/sat/0/0_0'],
    ['a webp suffix', '/api/v1/maps/testmap/tiles/sat/0/0_0.webp'],
  ])('answers 404 MAP_TILE_NOT_FOUND for %s', async (_label, url) => {
    await importPack();
    try {
      const response = await call('GET', url, admin);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response)).toBe('MAP_TILE_NOT_FOUND');
    } finally {
      await call('DELETE', '/api/v1/maps/testmap', admin);
    }
  });

  it('answers 500 for an unexpected failure instead of leaking its message', async () => {
    const spy = vi.spyOn(app.mapPacks, 'deletePack').mockImplementation(() => {
      throw new Error('disk exploded at C:\\secret');
    });
    try {
      const response = await call('DELETE', '/api/v1/maps/testmap', admin);
      expect(response.statusCode).toBe(500);
      expect(errorOf(response)).toBe('INTERNAL_SERVER_ERROR');
      expect(response.body).not.toContain('secret');
    } finally {
      spy.mockRestore();
    }
  });

  it('serves the tactical state of a stopped server with its vanilla overlays', async () => {
    const response = await call('GET', `/api/v1/servers/${SERVER_ID}/world/tactical`, admin);
    expect(response.statusCode).toBe(200);
    const body = serverTacticalMapResponseSchema.parse(response.json());
    expect(body).toMatchObject({ serverId: SERVER_ID, worldName: 'testmap', source: 'none' });
    expect(body.overlays.map(l => l.id)).toEqual(['vanilla-world-events']);
  });

  it('serves loot data with only the mission folder name', async () => {
    const response = await call('GET', `/api/v1/servers/${SERVER_ID}/world/loot`, admin);
    expect(response.statusCode).toBe(200);
    expect(serverLootMapResponseSchema.parse(response.json()).missionPath).toBe(
      'dayzOffline.testmap',
    );
  });

  it.each(['tactical', 'loot'])('rejects a malformed server id on %s with 400', async kind => {
    const response = await call('GET', `/api/v1/servers/not-a-uuid/world/${kind}`, admin);
    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('VALIDATION_FAILED');
  });

  it.each(['tactical', 'loot'])(
    'answers 404 SERVER_NOT_FOUND on %s for an unknown server',
    async kind => {
      const response = await call(
        'GET',
        `/api/v1/servers/${MISSING_SERVER_ID}/world/${kind}`,
        admin,
      );
      expect(response.statusCode).toBe(404);
      expect(errorOf(response)).toBe('SERVER_NOT_FOUND');
    },
  );
});
