import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  apiErrorResponseSchema,
  DEFAULT_RESTART_SCHEDULE_TIMES,
  restartScheduleListResponseSchema,
  restartScheduleSchema,
  SERVER_STATUS,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  initDatabase,
  serverRestartSchedules,
  servers,
} from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { sseHub } from '../services/realtime/sse-hub';

describe('Server Restart Schedules Routes (/api/v1/servers/:id/restart-schedules)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let adminToken: string;
  let setupToken: string;

  const missingServerId = '99999999-9999-4999-8999-999999999999';
  const missingScheduleId = '88888888-8888-4888-8888-888888888888';
  let serverId: string;

  beforeAll(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    const config = loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
    });

    app = buildApp({ config, db: dbInstance, skipLifecycleReconcile: true });
    await app.ready();

    adminToken = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    setupToken = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  beforeEach(async () => {
    dbInstance.db.delete(serverRestartSchedules).run();
    dbInstance.db.delete(servers).run();

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/servers',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'DayZ Chernarus',
        installPath: process.platform === 'win32' ? 'C:\\DayZServer' : '/opt/dayz',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
      },
    });
    expect(created.statusCode).toBe(201);
    serverId = created.json().id;
  });

  it('seeds the four default disabled schedules when a server is created and lists them sorted', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(200);
    const body = restartScheduleListResponseSchema.parse(res.json());
    expect(body.schedules.map(s => s.timeOfDay)).toEqual([...DEFAULT_RESTART_SCHEDULE_TIMES]);
    expect(body.schedules.every(s => s.enabled === false)).toBe(true);
    expect(body.hostTimeZone.length).toBeGreaterThan(0);
    expect(body.nextRunAt).toBeNull();
  });

  it('lists the next run of an added time', async () => {
    const headers = { authorization: `Bearer ${adminToken}` };
    const url = `/api/v1/servers/${serverId}/restart-schedules`;
    await app.inject({ method: 'POST', url, headers, payload: { timeOfDay: '03:30' } });

    const res = await app.inject({ method: 'GET', url, headers });

    const next = new Date(restartScheduleListResponseSchema.parse(res.json()).nextRunAt ?? 0);
    expect([next.getHours(), next.getMinutes()]).toEqual([3, 30]);
    expect(next.getTime()).toBeGreaterThan(Date.now());
    expect(next.getTime() - Date.now()).toBeLessThanOrEqual(25 * 3_600_000);
  });

  it('pushes a failed scheduled restart to the connected consoles', async () => {
    const soon = new Date(Date.now() + 60_000);
    const timeOfDay = [soon.getHours(), soon.getMinutes()]
      .map(part => String(part).padStart(2, '0'))
      .join(':');
    await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { timeOfDay },
    });
    dbInstance.db.update(servers).set({ status: SERVER_STATUS.RUNNING }).run();
    const restart = vi.spyOn(app.lifecycle, 'restart').mockRejectedValueOnce(new Error('no RCON'));
    const broadcast = vi.spyOn(sseHub, 'broadcast');

    await app.restartScheduler.tick();

    expect(broadcast).toHaveBeenCalledWith(
      'server.restart.failed',
      expect.objectContaining({ serverId, message: 'no RCON' }),
    );
    restart.mockRestore();
    broadcast.mockRestore();
  });

  it('refuses to add a time to an unknown server', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${missingServerId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { timeOfDay: '03:30' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('rejects malformed ids and a schedule of another server', async () => {
    const headers = { authorization: `Bearer ${adminToken}` };
    const url = `/api/v1/servers/${serverId}/restart-schedules`;

    const malformed = await app.inject({ method: 'DELETE', url: `${url}/nope`, headers });
    expect(malformed.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'PATCH',
      url: `${url}/${missingScheduleId}`,
      headers,
      payload: { enabled: true },
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().errorCode).toBe('RESTART_SCHEDULE_NOT_FOUND');
  });

  it('reports an error when the countdown of a deleted time cannot be cancelled', async () => {
    const headers = { authorization: `Bearer ${adminToken}` };
    const url = `/api/v1/servers/${serverId}/restart-schedules`;
    const list = await app.inject({ method: 'GET', url, headers });
    const [first] = restartScheduleListResponseSchema.parse(list.json()).schedules;
    dbInstance.db.update(servers).set({ pendingStopScheduleId: first.id }).run();
    const cancel = vi
      .spyOn(app.lifecycle, 'cancelPendingStop')
      .mockRejectedValueOnce(new Error('database is locked'));

    const res = await app.inject({ method: 'DELETE', url: `${url}/${first.id}`, headers });

    expect(res.statusCode).toBe(500);
    cancel.mockRestore();
  });

  it('switches the backup of a time, also while a backup holds the files, and audits it', async () => {
    const headers = { authorization: `Bearer ${adminToken}` };
    const url = `/api/v1/servers/${serverId}/restart-schedules`;
    const list = await app.inject({ method: 'GET', url, headers });
    const [first] = restartScheduleListResponseSchema.parse(list.json()).schedules;
    expect(first.backup).toBe(false);
    let release: () => void = () => undefined;
    app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId,
      lockedServerIds: [serverId],
      label: 'Backup',
      run: () => new Promise<void>(resolve => (release = resolve)),
    });
    await Promise.resolve();

    const res = await app.inject({
      method: 'PATCH',
      url: `${url}/${first.id}`,
      headers,
      payload: { backup: true },
    });
    release();

    expect(res.statusCode).toBe(200);
    expect(restartScheduleSchema.parse(res.json()).backup).toBe(true);
    expect(
      dbInstance.sqlite.prepare("SELECT * FROM audit_log WHERE action = 'scheduleEdit'").all(),
    ).not.toEqual([]);

    const refused = await app.inject({
      method: 'PATCH',
      url: `${url}/${first.id}`,
      headers: { authorization: `Bearer ${setupToken}` },
      payload: { backup: false },
    });
    expect(refused.statusCode).toBe(403);
  });

  it('rejects unauthenticated and non-admin requests', async () => {
    const unauth = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
    });
    expect(unauth.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${setupToken}` },
      payload: { timeOfDay: '03:00' },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('creates a new daily restart time (enabled by default) and rejects duplicates or invalid times', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { timeOfDay: '03:30' },
    });

    expect(created.statusCode).toBe(201);
    const schedule = restartScheduleSchema.parse(created.json());
    expect(schedule.timeOfDay).toBe('03:30');
    expect(schedule.enabled).toBe(true);

    // Duplicate timeOfDay returns 409 with fieldErrors.timeOfDay
    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { timeOfDay: '03:30' },
    });
    expect(duplicate.statusCode).toBe(409);
    const dupErr = apiErrorResponseSchema.parse(duplicate.json());
    expect(dupErr.errorCode).toBe('RESTART_SCHEDULE_TIME_CONFLICT');
    expect(dupErr.fieldErrors?.timeOfDay?.code).toBe('RESTART_SCHEDULE_TIME_CONFLICT');

    // Malformed timeOfDay returns 400 VALIDATION_FAILED
    const invalid = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { timeOfDay: '25:00' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(apiErrorResponseSchema.parse(invalid.json()).errorCode).toBe('VALIDATION_FAILED');
  });

  it('updates enabled state and timeOfDay (even while server is running) and detects time conflicts', async () => {
    dbInstance.db
      .update(servers)
      .set({ status: SERVER_STATUS.RUNNING })
      .where(eq(servers.id, serverId))
      .run();

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const [first] = restartScheduleListResponseSchema.parse(listRes.json()).schedules;

    // Enable the 00:00 schedule
    const enabledRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/servers/${serverId}/restart-schedules/${first.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { enabled: true },
    });
    expect(enabledRes.statusCode).toBe(200);
    expect(restartScheduleSchema.parse(enabledRes.json()).enabled).toBe(true);

    // Edit timeOfDay to a free slot
    const editedRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/servers/${serverId}/restart-schedules/${first.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { timeOfDay: '01:15' },
    });
    expect(editedRes.statusCode).toBe(200);
    expect(restartScheduleSchema.parse(editedRes.json()).timeOfDay).toBe('01:15');

    // Editing to an existing slot (06:00) conflicts
    const conflictRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/servers/${serverId}/restart-schedules/${first.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { timeOfDay: '06:00' },
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(apiErrorResponseSchema.parse(conflictRes.json()).errorCode).toBe(
      'RESTART_SCHEDULE_TIME_CONFLICT',
    );

    // Empty body is rejected
    const emptyRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/servers/${serverId}/restart-schedules/${first.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {},
    });
    expect(emptyRes.statusCode).toBe(400);
  });

  it('deletes a restart schedule and returns 404 for unknown server or schedule', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${serverId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const [first] = restartScheduleListResponseSchema.parse(listRes.json()).schedules;

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${serverId}/restart-schedules/${first.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json()).toEqual({ success: true });

    const delAgain = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${serverId}/restart-schedules/${first.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delAgain.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(delAgain.json()).errorCode).toBe(
      'RESTART_SCHEDULE_NOT_FOUND',
    );

    const missingServer = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${missingServerId}/restart-schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(missingServer.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(missingServer.json()).errorCode).toBe('SERVER_NOT_FOUND');

    const missingScheduleOnMissingServer = await app.inject({
      method: 'PATCH',
      url: `/api/v1/servers/${missingServerId}/restart-schedules/${missingScheduleId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { enabled: true },
    });
    expect(missingScheduleOnMissingServer.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(missingScheduleOnMissingServer.json()).errorCode).toBe(
      'SERVER_NOT_FOUND',
    );
  });
});
