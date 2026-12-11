import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { apiErrorResponseSchema, serverQuerySchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { A2sQueryError } from '../services/query/a2s-info';

const RUNNING_ID = '33333333-3333-4333-a333-333333333333';
const STOPPED_ID = '44444444-4444-4444-a444-444444444444';

describe('Server Query Route (GET /api/v1/servers/:id/query)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let adminToken: string;
  const a2sQuery = vi.fn();

  beforeAll(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbInstance,
      a2sQuery,
    });
    await app.ready();
    adminToken = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;

    const now = new Date();
    const server = (
      id: string,
      name: string,
      status: 'running' | 'stopped',
      queryPort: number,
    ) => ({
      id,
      name,
      status,
      installPath: '/opt/dayz',
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      gamePort: 2302,
      queryPort,
      createdAt: now,
      updatedAt: now,
    });
    dbInstance.db
      .insert(servers)
      .values([
        server(RUNNING_ID, 'Running', 'running', 27016),
        server(STOPPED_ID, 'Stopped', 'stopped', 27017),
      ])
      .run();
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  const get = (id: string, token?: string) =>
    app.inject({
      method: 'GET',
      url: `/api/v1/servers/${id}/query`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  it('returns the live info of a running server', async () => {
    a2sQuery.mockResolvedValueOnce({
      name: 'Running',
      map: 'chernarusplus',
      players: 7,
      maxPlayers: 60,
      bots: 0,
      version: '1.26.158',
      passwordProtected: false,
      vac: true,
      keywords: '',
      rttMs: 3,
    });

    const response = await get(RUNNING_ID, adminToken);

    expect(response.statusCode).toBe(200);
    const body = serverQuerySchema.parse(response.json());
    expect(body.available && body.info.players).toBe(7);
    expect(a2sQuery).toHaveBeenCalledWith({ host: '127.0.0.1', port: 27016 });
  });

  it('asks the game server once for requests within the cache time', async () => {
    a2sQuery.mockClear();

    await get(RUNNING_ID, adminToken);
    await get(RUNNING_ID, adminToken);

    expect(a2sQuery.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('answers 200 with the state "not-running" for a stopped server, without querying', async () => {
    a2sQuery.mockClear();

    const response = await get(STOPPED_ID, adminToken);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ available: false, reason: 'not-running' });
    expect(a2sQuery).not.toHaveBeenCalled();
  });

  it('answers 200 with the failure reason when the server does not answer', async () => {
    const other = '55555555-5555-4555-a555-555555555555';
    const now = new Date();
    dbInstance.db
      .insert(servers)
      .values({
        id: other,
        name: 'Silent',
        status: 'running',
        installPath: '/opt/dayz',
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        gamePort: 2402,
        queryPort: 27116,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    a2sQuery.mockRejectedValueOnce(new A2sQueryError('TIMEOUT', 'silent'));

    const response = await get(other, adminToken);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ available: false, reason: 'timeout' });
  });

  it('returns 404 for an unknown server and 401 without a session', async () => {
    const missing = await get('66666666-6666-4666-a666-666666666666', adminToken);
    expect(missing.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(missing.json()).errorCode).toBe('SERVER_NOT_FOUND');

    expect((await get(RUNNING_ID)).statusCode).toBe(401);
  });
});
