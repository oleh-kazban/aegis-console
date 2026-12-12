import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  apiErrorResponseSchema,
  SERVER_TELEMETRY_EVENT,
  serverTelemetrySchema,
} from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { sseHub } from '../services/realtime/sse-hub';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

const RUNNING_ID = '33333333-3333-4333-a333-333333333333';
const STOPPED_ID = '44444444-4444-4444-a444-444444444444';
const PID = 1000;

describe('Server Telemetry Route (GET /api/v1/servers/:id/telemetry)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let adminToken: string;
  const processes = new FakeProcessManager();

  beforeAll(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    processes.alive.set(PID, `token-${PID}`);
    processes.usage.set(PID, { cpuSeconds: 3, memoryBytes: 2_000_000_000 });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbInstance,
      processManager: processes,
      skipLifecycleReconcile: true,
    });
    await app.ready();
    adminToken = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;

    const now = new Date();
    const server = (
      id: string,
      name: string,
      status: 'running' | 'stopped',
      pid: number | null,
    ) => ({
      id,
      name,
      status,
      installPath: process.cwd(),
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      gamePort: status === 'running' ? 2302 : 2402,
      queryPort: status === 'running' ? 27016 : 27116,
      processPid: pid,
      processStartToken: pid === null ? null : `token-${pid}`,
      createdAt: now,
      updatedAt: now,
    });
    dbInstance.db
      .insert(servers)
      .values([
        server(RUNNING_ID, 'Running', 'running', PID),
        server(STOPPED_ID, 'Stopped', 'stopped', null),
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
      url: `/api/v1/servers/${id}/telemetry`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  it('returns no samples before the first round', async () => {
    const response = await get(RUNNING_ID, adminToken);
    expect(response.statusCode).toBe(200);
    expect(serverTelemetrySchema.parse(response.json())).toEqual({ samples: [] });
  });

  it('samples a running server, pushes the sample over SSE and returns it', async () => {
    const pushed: unknown[] = [];
    const original = sseHub.broadcast.bind(sseHub);
    sseHub.broadcast = (event, data) => {
      if (event === SERVER_TELEMETRY_EVENT) pushed.push(data);
      original(event, data);
    };
    try {
      await app.telemetry.sampleOnce();
    } finally {
      sseHub.broadcast = original;
    }

    const response = await get(RUNNING_ID, adminToken);
    const { samples } = serverTelemetrySchema.parse(response.json());
    expect(samples).toHaveLength(1);
    expect(samples[0].process?.memoryBytes).toBe(2_000_000_000);
    expect(samples[0].host.diskTotalBytes).toBeGreaterThan(0);
    expect(pushed).toContainEqual({ serverId: RUNNING_ID, sample: samples[0] });
  });

  it('samples the host of a stopped server, with no process reading', async () => {
    const response = await get(STOPPED_ID, adminToken);
    expect(response.statusCode).toBe(200);
    const { samples } = serverTelemetrySchema.parse(response.json());
    expect(samples).toHaveLength(1);
    expect(samples[0].process).toBeNull();
    expect(samples[0].host.memoryTotalBytes).toBeGreaterThan(0);
  });

  it('returns 404 for an unknown server and 401 without a session', async () => {
    const missing = await get('66666666-6666-4666-a666-666666666666', adminToken);
    expect(missing.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(missing.json()).errorCode).toBe('SERVER_NOT_FOUND');

    expect((await get(RUNNING_ID)).statusCode).toBe(401);
  });
});
