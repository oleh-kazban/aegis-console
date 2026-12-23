import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { backgroundTasksListResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

describe('Task Routes (/api/v1/tasks)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let adminToken: string;
  let setupToken: string;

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
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  const call = (method: 'GET' | 'POST', url: string, token?: string) =>
    app.inject({
      method,
      url: `/api/v1/tasks${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  const startRunningTask = () =>
    app.taskRegistry.startSteamCmdTask({
      kind: 'mod_download',
      serverId: null,
      label: 'Route test task',
      run: ctx =>
        new Promise<void>(resolve => {
          ctx.signal.addEventListener('abort', () => resolve(), { once: true });
        }),
    });

  it('rejects an unauthenticated list request with 401', async () => {
    expect((await call('GET', '/')).statusCode).toBe(401);
  });

  it('lists the registry tasks for a signed-in session', async () => {
    const task = startRunningTask();

    const res = await call('GET', '/', adminToken);

    expect(res.statusCode).toBe(200);
    const body = backgroundTasksListResponseSchema.parse(res.json());
    expect(body.tasks.map(t => t.id)).toContain(task.id);
    app.taskRegistry.cancel(task.id);
    await expect.poll(() => app.taskRegistry.isSteamCmdBusy()).toBe(false);
  });

  it('refuses cancel for a non-admin session with 403', async () => {
    const res = await call('POST', '/any-id/cancel', setupToken);
    expect(res.statusCode).toBe(403);
    expect(res.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
  });

  it('answers 404 when the task id is unknown', async () => {
    const res = await call('POST', '/missing-id/cancel', adminToken);
    expect(res.statusCode).toBe(404);
    expect(res.json().errorCode).toBe('VALIDATION_FAILED');
  });

  it('cancels a running task and then answers 404 for the finished one', async () => {
    const task = startRunningTask();

    const res = await call('POST', `/${task.id}/cancel`, adminToken);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    await expect.poll(() => app.taskRegistry.get(task.id)?.state).toBe('cancelled');
    expect((await call('POST', `/${task.id}/cancel`, adminToken)).statusCode).toBe(404);
  });
});
