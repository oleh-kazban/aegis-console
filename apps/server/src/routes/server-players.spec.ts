import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { apiErrorResponseSchema, serverPlayersSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import {
  FakePlayerRcon,
  PARSED_PLAYERS,
  PLAYERS_REPLY,
} from '../services/players/__fixtures__/fake-player-rcon';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';
import { FakeRconSessions } from '../services/server/__fixtures__/fake-rcon-session';

const RUNNING_ID = '33333333-3333-4333-a333-333333333333';
const STOPPED_ID = '44444444-4444-4444-a444-444444444444';
const PASSWORD = 'Rcon!Pass_42';

interface Harness {
  app: FastifyInstance;
  db: DatabaseInstance;
  players: FakePlayerRcon;
  stopRcon: FakeRconSessions;
  adminToken: string;
  closed: boolean;
}

const open: Harness[] = [];

async function createHarness(): Promise<Harness> {
  const db = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  const row = {
    installPath: '/opt/dayz',
    profilePath: 'profiles',
    missionPath: 'mpmissions/dayzOffline.chernarusplus',
    rconPassword: PASSWORD,
    createdAt: now,
    updatedAt: now,
  };
  db.db
    .insert(servers)
    .values([
      {
        ...row,
        id: RUNNING_ID,
        name: 'Running',
        status: 'running',
        processPid: 4242,
        processStartToken: 'token-4242',
        processStartedAt: new Date(1_000),
      },
      { ...row, id: STOPPED_ID, name: 'Stopped', status: 'stopped', gamePort: 2402 },
    ])
    .run();

  const processes = new FakeProcessManager();
  processes.alive.set(4242, 'token-4242');
  const players = new FakePlayerRcon();
  players.commandResult = () => ({ ok: true, response: PLAYERS_REPLY });
  const stopRcon = new FakeRconSessions();
  const app = buildApp({
    config: loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
    }),
    db,
    processManager: processes,
    readinessProbe: async () => false,
    rconSessionFactory: stopRcon.factory,
    playerRconFactory: players.factory,
  });
  await app.ready();
  const harness = {
    app,
    db,
    players,
    stopRcon,
    adminToken: signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken,
    closed: false,
  };
  open.push(harness);
  return harness;
}

afterEach(async () => {
  for (const h of open.splice(0)) {
    if (!h.closed) await h.app.close();
    h.db.close();
  }
});

const get = (h: Harness, id = RUNNING_ID, token: string | null = h.adminToken) =>
  h.app.inject({
    method: 'GET',
    url: `/api/v1/servers/${id}/players`,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

const post = (h: Harness, action: string, payload?: Record<string, unknown>) =>
  h.app.inject({
    method: 'POST',
    url: `/api/v1/servers/${RUNNING_ID}/${action}`,
    headers: { authorization: `Bearer ${h.adminToken}` },
    payload,
  });

describe('GET /api/v1/servers/:id/players', () => {
  it('returns the connected players without the RCON password', async () => {
    const h = await createHarness();

    const response = await get(h);

    expect(response.statusCode).toBe(200);
    const body = serverPlayersSchema.parse(response.json());
    expect(body.available && body.players).toEqual(PARSED_PLAYERS);
    expect(response.body).not.toContain(PASSWORD);
  });

  it('answers 200 not-running for a stopped server without any RCON traffic', async () => {
    const h = await createHarness();

    const response = await get(h, STOPPED_ID);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ available: false, reason: 'not-running' });
    expect(h.players.sessions).toHaveLength(0);
  });

  it('answers 200 with the reason when RCON rejects the password', async () => {
    const h = await createHarness();
    h.players.loginResult = { ok: false, error: 'login_failed', message: 'rejected' };

    const response = await get(h);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ available: false, reason: 'login-failed' });
  });

  const refusals = [
    { who: 'no session', role: null, id: RUNNING_ID, status: 401 },
    { who: 'a non-admin', role: 'setup', id: RUNNING_ID, status: 403 },
    {
      who: 'an unknown server',
      role: 'admin',
      id: '66666666-6666-4666-a666-666666666666',
      status: 404,
    },
    { who: 'a malformed id', role: 'admin', id: 'not-a-uuid', status: 400 },
  ] as const;
  const errorCodes = {
    401: undefined,
    403: 'AUTH_FORBIDDEN_ADMIN_REQUIRED',
    404: 'SERVER_NOT_FOUND',
    400: 'VALIDATION_FAILED',
  };

  it.each(refusals)('refuses $who without RCON traffic', async ({ role, id, status }) => {
    const errorCode = errorCodes[status];
    const h = await createHarness();
    const token = role && signSession(h.app, { sub: `${role}-id`, role }).accessToken;

    const response = await get(h, id, token);

    expect(response.statusCode).toBe(status);
    if (errorCode) {
      expect(apiErrorResponseSchema.parse(response.json()).errorCode).toBe(errorCode);
    }
    expect(h.players.sessions).toHaveLength(0);
  });
});

describe('the held player session across server events', () => {
  async function holding() {
    const h = await createHarness();
    await get(h);
    expect(h.players.open).toBe(1);
    return h;
  }

  it('is released when the server is force-stopped', async () => {
    const h = await holding();

    expect((await post(h, 'force-stop')).statusCode).toBe(200);

    expect(h.players.open).toBe(0);
    expect((await get(h)).json()).toEqual({ available: false, reason: 'not-running' });
    expect(h.players.sessions).toHaveLength(1);
  });

  it.each(['stop', 'restart'])('lets a graceful %s work and is then released', async action => {
    const h = await holding();

    const response = await post(h, action);

    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('stopping');
    expect(h.stopRcon.commands).toEqual(['#shutdown']);
    expect(h.players.commands).toEqual(['players']);
    expect(h.players.open).toBe(0);
  });

  it('stays while a delayed stop warns and is cancelled, both over their own sessions', async () => {
    const h = await holding();

    expect((await post(h, 'stop', { delaySec: 300, message: 'Soon' })).statusCode).toBe(200);
    expect((await post(h, 'stop/cancel')).statusCode).toBe(200);

    expect(h.stopRcon.commands[0]).toBe('#say -1 Soon');
    expect(h.players.commands).toEqual(['players']);
    expect(h.players.open).toBe(1);
  });

  it('is released when Aegis shuts down', async () => {
    const h = await holding();

    await h.app.close();
    h.closed = true;

    expect(h.players.open).toBe(0);
  });

  it('logs in with the new settings once a stopped server was changed and runs again', async () => {
    const h = await holding();
    await post(h, 'force-stop');
    h.db.db
      .update(servers)
      .set({ rconPort: 2999, status: 'running' })
      .where(eq(servers.id, RUNNING_ID))
      .run();

    await get(h);

    expect(h.players.sessions).toHaveLength(2);
    expect(h.players.sessions[1]?.target.port).toBe(2999);
  });
});
