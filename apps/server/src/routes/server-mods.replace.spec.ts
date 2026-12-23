import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { ServiceError } from '../services/service-error';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const MISSING_ID = '99999999-9999-4999-8999-999999999999';
const MOD_ID = '22222222-2222-4222-8222-222222222222';

describe('POST /api/v1/servers/:id/mods/replace-real-folders', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let adminToken: string;
  let setupToken: string;

  beforeAll(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbInstance,
    });
    await app.ready();
    adminToken = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    setupToken = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;
    const now = new Date();
    dbInstance.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'DayZ Chernarus',
        status: 'stopped',
        installPath: '/opt/dayz/a',
        profilePath: '/opt/dayz/a/profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  const post = (serverId: string, payload: object | undefined, token: string | null = adminToken) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/servers/${serverId}/mods/replace-real-folders`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(payload ? { payload } : {}),
    });

  it('answers 200 with the service result and passes the server and ids', async () => {
    const result = {
      results: [{ modId: MOD_ID, name: 'CF', folderName: '@CF', outcome: 'replaced' }],
    };
    const spy = vi.spyOn(app.modReplace, 'replace').mockResolvedValue({
      results: [{ modId: MOD_ID, name: 'CF', folderName: '@CF', outcome: 'replaced' }],
    });

    const res = await post(SERVER_ID, { modIds: [MOD_ID] });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(result);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: SERVER_ID }), [MOD_ID]);
  });

  it('answers 401 without a session', async () => {
    const spy = vi.spyOn(app.modReplace, 'replace');

    const res = await post(SERVER_ID, { modIds: [MOD_ID] }, null);

    expect(res.statusCode).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });

  it('answers 403 for a caller without the admin role', async () => {
    const spy = vi.spyOn(app.modReplace, 'replace');

    const res = await post(SERVER_ID, { modIds: [MOD_ID] }, setupToken);

    expect(res.statusCode).toBe(403);
    expect(spy).not.toHaveBeenCalled();
  });

  it('answers 404 SERVER_NOT_FOUND for an unknown server', async () => {
    const res = await post(MISSING_ID, { modIds: [MOD_ID] });

    expect(res.statusCode).toBe(404);
    expect(res.json().errorCode).toBe('SERVER_NOT_FOUND');
  });

  it.each([{ modIds: [] }, { modIds: ['nope'] }, {}])(
    'answers 400 VALIDATION_FAILED for the body %j',
    async body => {
      const spy = vi.spyOn(app.modReplace, 'replace');

      const res = await post(SERVER_ID, body);

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('VALIDATION_FAILED');
      expect(spy).not.toHaveBeenCalled();
    },
  );

  it.each(['SERVER_RUNNING_CONFIG_LOCKED', 'TASK_CONCURRENCY_CONFLICT'] as const)(
    'maps a %s refusal to 409 with its error code',
    async code => {
      vi.spyOn(app.modReplace, 'replace').mockRejectedValue(new ServiceError(409, code, 'no'));

      const res = await post(SERVER_ID, { modIds: [MOD_ID] });

      expect(res.statusCode).toBe(409);
      expect(res.json().errorCode).toBe(code);
    },
  );

  it('is wired to the real service: 409 when the Workshop path is not configured', async () => {
    const res = await post(SERVER_ID, { modIds: [MOD_ID] });

    expect(res.statusCode).toBe(409);
    expect(res.json().errorCode).toBe('STEAM_WORKSHOP_PATH_NOT_CONFIGURED');
  });
});
