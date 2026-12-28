import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { auditFiltersResponseSchema, auditListResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const BASE = '/api/v1/audit';

describe('Audit routes (/api/v1/audit)', () => {
  let app: FastifyInstance;
  let dbi: DatabaseInstance;
  let root: string;

  beforeEach(async () => {
    dbi = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbi,
    });
    await app.ready();
    root = signSession(app, { role: 'root', username: 'owner' }).accessToken;
  });

  afterEach(async () => {
    await app.close();
    dbi.close();
  });

  const get = (url: string, token = root) =>
    app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
  const seed = () => {
    for (let i = 1; i <= 26; i++) {
      app.auditLog.record({ action: 'signIn', actorType: 'user', actor: 'alice', target: `${i}` });
    }
    app.auditLog.record({
      action: 'scheduledRestart',
      actorType: 'system',
      serverId: SERVER_ID,
      serverName: 'Chernarus',
    });
    app.auditLog.recordFailedSignIn({
      username: null,
      clientAddress: '203.0.113.1',
      reason: 'unknown_user',
    });
  };
  const list = async (query = '') => {
    const res = await get(`${BASE}${query}`);
    expect(res.statusCode).toBe(200);
    return auditListResponseSchema.parse(res.json());
  };

  it('answers an empty log with no entries', async () => {
    expect(await list()).toEqual({ entries: [], total: 0, page: 1, pageSize: 25 });
  });

  it('pages newest first, 25 per page (AC-11)', async () => {
    seed();

    const first = await list();
    const second = await list('?page=2');

    expect(first.total).toBe(28);
    expect(first.entries).toHaveLength(25);
    expect(first.entries[0].action).toBe('signInFailed');
    expect(second.page).toBe(2);
    expect(second.entries.map(e => e.target)).toEqual(['3', '2', '1']);
  });

  it('applies operator, server and failed sign-in filters (AC-12)', async () => {
    seed();

    expect((await list('?actor=system')).total).toBe(1);
    expect((await list('?actor=user:alice')).total).toBe(26);
    expect((await list(`?serverId=${SERVER_ID}`)).total).toBe(1);
    expect((await list(`?serverId=${SERVER_ID}&actor=user:alice`)).total).toBe(0);
    expect((await list('?failedSignIns=false')).total).toBe(27);
  });

  it('lists the filter options from the records', async () => {
    seed();

    const res = await get(`${BASE}/filters`);

    expect(auditFiltersResponseSchema.parse(res.json())).toEqual({
      operators: ['alice'],
      servers: [{ id: SERVER_ID, name: 'Chernarus' }],
    });
  });

  it.each([
    '?page=0',
    '?page=abc',
    '?page=1.5',
    '?actor=alice',
    `?actor=user:${'a'.repeat(200)}`,
    '?actor=system&actor=system',
    '?serverId=nope',
    '?failedSignIns=yes',
  ])('rejects the query %s with 400', async query => {
    const res = await get(`${BASE}${query}`);

    expect(res.statusCode).toBe(400);
    expect(res.json().errorCode).toBe('VALIDATION_FAILED');
  });

  it('treats a quote in the operator filter as plain text', async () => {
    seed();

    expect((await list(`?actor=${encodeURIComponent("user:alice' OR '1'='1")}`)).total).toBe(0);
  });

  describe.each([BASE, `${BASE}/filters`])('access to %s (AC-14)', url => {
    it('answers 401 without a session', async () => {
      const res = await app.inject({ method: 'GET', url });

      expect(res.statusCode).toBe(401);
    });

    it.each([
      ['admin', 'AUTH_FORBIDDEN_ROOT_REQUIRED'],
      ['setup', 'AUTH_FORBIDDEN_ADMIN_REQUIRED'],
    ] as const)('answers 403 to the %s account with no data', async (role, errorCode) => {
      seed();
      const { accessToken } = signSession(app, { role });

      const res = await get(url, accessToken);

      expect(res.statusCode).toBe(403);
      expect(res.json().errorCode).toBe(errorCode);
      expect(res.body).not.toContain('alice');
    });
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'has no %s route, so records cannot be changed (NFR-1)',
    async method => {
      seed();

      for (const url of [BASE, `${BASE}/1`]) {
        const res = await app.inject({
          method,
          url,
          headers: { authorization: `Bearer ${root}` },
        });
        expect(res.statusCode).toBe(404);
      }
      expect((await list()).total).toBe(28);
    },
  );
});
