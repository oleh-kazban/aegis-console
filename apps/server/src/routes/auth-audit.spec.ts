import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { DEFAULT_TEST_PASSWORD, insertUser } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

const ADDRESS = '192.0.2.7';
/** A password typed into the username field. */
const TYPED = 'Hunter2-Secret-Value!';

describe('sign-in records (AC-5 to AC-9)', () => {
  let app: FastifyInstance;
  let dbi: DatabaseInstance;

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
  });

  afterEach(async () => {
    await app.close();
    dbi.close();
  });

  const login = (usernameOrEmail: string, password = 'wrong-password') =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: ADDRESS,
      payload: { usernameOrEmail, password },
    });
  const rows = () =>
    dbi.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all() as Record<string, unknown>[];
  const reason = () => JSON.parse(rows()[0].details as string).reason;

  it('records the username, address and time of a successful sign-in', async () => {
    insertUser(dbi, { username: 'alice' });
    const before = Date.now();

    const res = await login('alice', DEFAULT_TEST_PASSWORD);

    expect(res.statusCode).toBe(200);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      action: 'signIn',
      actor_type: 'user',
      actor: 'alice',
      client_address: ADDRESS,
    });
    expect(rows()[0].at).toBeGreaterThanOrEqual(before);
    expect(JSON.stringify(rows())).not.toContain(DEFAULT_TEST_PASSWORD);
  });

  it('names the stored username, not the typed email, for a wrong password', async () => {
    insertUser(dbi, { username: 'alice', email: 'alice@dsm.local' });

    const res = await login(' ALICE@dsm.local ');

    expect(res.statusCode).toBe(401);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      action: 'signInFailed',
      actor_type: 'none',
      actor: null,
      target: 'alice',
      client_address: ADDRESS,
    });
    expect(reason()).toBe('wrong_password');
    expect(JSON.stringify(rows())).not.toMatch(/ALICE@|wrong-password/);
  });

  it('records a disabled account with that reason', async () => {
    insertUser(dbi, { username: 'gone', disabled: true });

    await login('gone', DEFAULT_TEST_PASSWORD);

    expect(rows()[0]).toMatchObject({ action: 'signInFailed', target: 'gone' });
    expect(reason()).toBe('disabled');
  });

  it('counts the delayed attempts on the same record (AC-6, AC-8)', async () => {
    insertUser(dbi, { username: 'alice' });
    for (let i = 0; i < 5; i++) await login('alice');

    const delayed = await login('alice');

    expect(delayed.statusCode).toBe(429);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ target: 'alice', attempts: 6 });
    expect(reason()).toBe('too_many_attempts');
  });

  it('keeps nothing of an unmatched username anywhere in storage or the API (AC-7)', async () => {
    const res = await login(TYPED);

    expect(res.statusCode).toBe(401);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ action: 'signInFailed', target: null, actor: null });
    expect(reason()).toBe('unknown_user');
    const { accessToken } = signSession(app, { role: 'root', username: 'owner' });
    const api = await app.inject({
      method: 'GET',
      url: '/api/v1/audit',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(api.json().entries).toHaveLength(1);
    for (const text of [JSON.stringify(rows()), api.body]) {
      expect(text.toLowerCase()).not.toContain('hunter2');
    }
  });

  it.each([DEFAULT_TEST_PASSWORD, 'wrong-password'])(
    'drops an IPv6 zone id from the recorded address (password %#)',
    async password => {
      insertUser(dbi, { username: 'alice' });

      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: `2001:db8::1%${'z'.repeat(600)}`,
        payload: { usernameOrEmail: 'alice', password },
      });

      expect(rows().map(r => r.client_address)).toEqual(['2001:db8::1']);
    },
  );

  it('adds no record for a request refused as invalid (AC-2)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {} });

    expect(res.statusCode).toBe(400);
    expect(rows()).toEqual([]);
  });
});
