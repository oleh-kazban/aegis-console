import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { BackgroundTaskDto, ServerUpdateStatusDto } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { ServiceError } from '../services/service-error';

describe('Server update routes (/api/v1/servers/:id)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let adminToken: string;
  let setupToken: string;

  const serverId = '11111111-1111-4111-a111-111111111111';
  const missingId = '99999999-9999-4999-8999-999999999999';

  beforeAll(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    const config = loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
    });
    app = buildApp({ config, db: dbInstance });
    await app.ready();
    adminToken = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    setupToken = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;

    const now = new Date();
    dbInstance.db
      .insert(servers)
      .values({
        id: serverId,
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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/v1/servers/${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload,
    });

  const task = { id: '33333333-3333-4333-8333-333333333333', kind: 'server_update' };
  const status = { updateAvailable: false } as unknown as ServerUpdateStatusDto;

  describe('GET update-status', () => {
    it('rejects an unauthenticated request with 401', async () => {
      expect((await call('GET', `${serverId}/update-status`)).statusCode).toBe(401);
    });

    it('answers 404 SERVER_NOT_FOUND for an unknown server', async () => {
      const res = await call('GET', `${missingId}/update-status`, adminToken);
      expect(res.statusCode).toBe(404);
      expect(res.json().errorCode).toBe('SERVER_NOT_FOUND');
    });

    it('answers 400 for an invalid refresh flag without calling the service', async () => {
      const spy = vi.spyOn(app.serverUpdate, 'getUpdateStatus');
      const res = await call('GET', `${serverId}/update-status?refresh=maybe`, adminToken);
      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('VALIDATION_FAILED');
      expect(spy).not.toHaveBeenCalled();
    });

    it.each([
      ['', false],
      ['?refresh=true', true],
      ['?refresh=1', true],
      ['?refresh=false', false],
    ])('returns the service status for query "%s" (refresh=%s)', async (query, refresh) => {
      const spy = vi.spyOn(app.serverUpdate, 'getUpdateStatus').mockResolvedValue(status);

      const res = await call('GET', `${serverId}/update-status${query}`, adminToken);

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(status);
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: serverId }), { refresh });
    });

    it('maps a service failure to its API error', async () => {
      vi.spyOn(app.serverUpdate, 'getUpdateStatus').mockRejectedValue(
        new ServiceError(409, 'INVALID_STEAMCMD_PATH', 'SteamCMD is not configured.'),
      );
      const res = await call('GET', `${serverId}/update-status`, adminToken);
      expect(res.statusCode).toBe(409);
      expect(res.json().errorCode).toBe('INVALID_STEAMCMD_PATH');
    });

    it('rethrows an unexpected error as a 500', async () => {
      vi.spyOn(app.serverUpdate, 'getUpdateStatus').mockRejectedValue(new Error('boom'));
      expect((await call('GET', `${serverId}/update-status`, adminToken)).statusCode).toBe(500);
    });
  });

  describe('POST update', () => {
    it('refuses a non-admin session with 403', async () => {
      const res = await call('POST', `${serverId}/update`, setupToken, {});
      expect(res.statusCode).toBe(403);
      expect(res.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    });

    it('answers 404 SERVER_NOT_FOUND for an unknown server', async () => {
      const res = await call('POST', `${missingId}/update`, adminToken, {});
      expect(res.statusCode).toBe(404);
      expect(res.json().errorCode).toBe('SERVER_NOT_FOUND');
    });

    it('answers 400 for an unknown mode without starting a task', async () => {
      const spy = vi.spyOn(app.serverUpdate, 'startUpdate');
      const res = await call('POST', `${serverId}/update`, adminToken, { mode: 'reinstall' });
      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('VALIDATION_FAILED');
      expect(spy).not.toHaveBeenCalled();
    });

    it.each([
      ['no body', undefined, 'update'],
      ['an empty body', {}, 'update'],
      ['verify mode', { mode: 'verify' }, 'verify'],
    ])('answers 202 with the started task for %s', async (_name, payload, mode) => {
      const spy = vi
        .spyOn(app.serverUpdate, 'startUpdate')
        .mockResolvedValue(task as unknown as BackgroundTaskDto);

      const res = await call('POST', `${serverId}/update`, adminToken, payload);

      expect(res.statusCode).toBe(202);
      expect(res.json()).toEqual({ task });
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: serverId }), mode);
    });

    it('maps a service failure to its API error', async () => {
      vi.spyOn(app.serverUpdate, 'startUpdate').mockRejectedValue(
        new ServiceError(409, 'TASK_CONCURRENCY_CONFLICT', 'Another task is running.'),
      );
      const res = await call('POST', `${serverId}/update`, adminToken, {});
      expect(res.statusCode).toBe(409);
      expect(res.json().errorCode).toBe('TASK_CONCURRENCY_CONFLICT');
    });
  });
});
