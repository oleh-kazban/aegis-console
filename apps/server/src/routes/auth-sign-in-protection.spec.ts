import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import nodeCrypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiErrorResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, sessions, users } from '@aegis/database';

import { DEFAULT_TEST_PASSWORD, dropEmailIndex, insertUser } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { LoginAttemptGuard } from '../services/identity/attempt-guard';

describe('Sign-in protection (AC-1, AC-2, AC-3, AC-7..AC-10)', () => {
  const T0 = 1_700_000_000_000;
  const SECOND_CLIENT = '192.0.2.50';
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let clock: { now: number };

  beforeEach(async () => {
    clock = { now: T0 };
    dbInstance = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbInstance,
      loginGuard: new LoginAttemptGuard({ now: () => clock.now }),
    });
    await app.ready();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    dbInstance.close();
  });

  const login = (usernameOrEmail: string, password: string, remoteAddress?: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress,
      payload: { usernameOrEmail, password },
    });
  const failTimes = async (usernameOrEmail: string, times: number, remoteAddress?: string) => {
    for (let i = 0; i < times; i++) {
      expect((await login(usernameOrEmail, 'wrong-password', remoteAddress)).statusCode).toBe(401);
    }
  };

  describe('delay after repeated failures', () => {
    it('answers the fifth failure with 401 and the sixth with 429 AUTH_TOO_MANY_ATTEMPTS', async () => {
      insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 5);

      const res = await login('admin', 'wrong-password');

      expect(res.statusCode).toBe(429);
      const body = res.json();
      expect(apiErrorResponseSchema.safeParse(body).success).toBe(true);
      expect(body.errorCode).toBe('AUTH_TOO_MANY_ATTEMPTS');
      expect(body.params).toEqual({ retryAfterSeconds: 1 });
      expect(res.headers['retry-after']).toBe('1');
    });

    it('does no password work while delayed', async () => {
      insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 5);
      const spy = vi.spyOn(nodeCrypto, 'scryptSync');

      const res = await login('admin', 'wrong-password');

      expect(res.statusCode).toBe(429);
      expect(spy).not.toHaveBeenCalled();
    });

    it('refuses the correct password during the delay and issues no session', async () => {
      const admin = insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 5);

      const res = await login('admin', DEFAULT_TEST_PASSWORD);

      expect(res.statusCode).toBe(429);
      expect(res.json().errorCode).toBe('AUTH_TOO_MANY_ATTEMPTS');
      expect(
        dbInstance.db.select().from(sessions).where(eq(sessions.userId, admin.id)).all(),
      ).toHaveLength(0);
    });

    it('accepts the correct password once the delay has passed', async () => {
      insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 5);

      clock.now = T0 + 1000;

      expect((await login('admin', DEFAULT_TEST_PASSWORD)).statusCode).toBe(200);
    });

    it('reports a longer delay after one more failure and does not extend it for refused attempts', async () => {
      insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 5);
      await login('admin', 'wrong-password');
      await login('admin', 'wrong-password');

      clock.now = T0 + 1000;
      expect((await login('admin', 'wrong-password')).statusCode).toBe(401);
      const res = await login('admin', 'wrong-password');

      expect(res.statusCode).toBe(429);
      expect(res.json().params).toEqual({ retryAfterSeconds: 2 });
      expect(res.headers['retry-after']).toBe('2');
    });

    it('does not delay another account', async () => {
      insertUser(dbInstance, { username: 'admin' });
      const other = insertUser(dbInstance, { username: 'other' });
      await failTimes('admin', 5);

      expect((await login('other', other.password)).statusCode).toBe(200);
    });

    it('resets the counter after a successful sign-in', async () => {
      insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 4);
      expect((await login('admin', DEFAULT_TEST_PASSWORD)).statusCode).toBe(200);

      await failTimes('admin', 4);

      expect((await login('admin', DEFAULT_TEST_PASSWORD)).statusCode).toBe(200);
    });

    it('resets the counter after 15 minutes without a failure', async () => {
      insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 4);

      clock.now = T0 + 15 * 60_000;
      await failTimes('admin', 4);

      expect((await login('admin', DEFAULT_TEST_PASSWORD)).statusCode).toBe(200);
    });

    it('applies the same rules to the setup account', async () => {
      const setup = insertUser(dbInstance, { role: 'setup', username: 'setup-user' });
      await failTimes('setup-user', 5);

      const refused = await login('setup-user', setup.password);
      clock.now = T0 + 1000;
      const accepted = await login('setup-user', setup.password);

      expect(refused.statusCode).toBe(429);
      expect(refused.json().errorCode).toBe('AUTH_TOO_MANY_ATTEMPTS');
      expect(accepted.statusCode).toBe(200);
    });
  });

  describe('unknown login names', () => {
    it('delays an unknown name with the same answer as a known one', async () => {
      insertUser(dbInstance, { username: 'admin' });
      await failTimes('admin', 5);
      const known = await login('admin', 'wrong-password');
      // Another client address keeps each phase under the per-IP limit of 10.
      await failTimes('ghost', 5, SECOND_CLIENT);

      const unknown = await login('ghost', 'wrong-password', SECOND_CLIENT);

      expect(unknown.statusCode).toBe(known.statusCode);
      expect(unknown.json()).toEqual(known.json());
      expect(unknown.headers['retry-after']).toBe(known.headers['retry-after']);
    });

    it('does not let failures of another spelling delay a real username', async () => {
      insertUser(dbInstance, { username: 'alice' });
      await failTimes('ALICE', 5);

      const res = await login('alice', 'wrong-password');

      expect(res.statusCode).toBe(401);
      expect(res.json().errorCode).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('does not let a delayed real username delay another spelling', async () => {
      insertUser(dbInstance, { username: 'alice' });
      await failTimes('alice', 5);

      const res = await login('ALICE', 'wrong-password');

      expect(res.statusCode).toBe(401);
      expect(res.json().errorCode).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('counts the spellings of an unknown email as one login', async () => {
      await failTimes(' ALICE@X.COM ', 3);
      await failTimes('alice@x.com', 2);

      const res = await login('alice@x.com', 'wrong-password');

      expect(res.statusCode).toBe(429);
      expect(res.json().errorCode).toBe('AUTH_TOO_MANY_ATTEMPTS');
    });
  });

  describe('equal password work (AC-1)', () => {
    it('runs one scrypt for an unknown name, a wrong password and a locked account', async () => {
      insertUser(dbInstance, { username: 'admin' });
      const locked = insertUser(dbInstance, { username: 'locked' });
      dbInstance.db.update(users).set({ passwordHash: '!' }).where(eq(users.id, locked.id)).run();
      // The first unknown login may derive the dummy hash; count from the second.
      await login('ghost', 'wrong-password');
      const spy = vi.spyOn(nodeCrypto, 'scryptSync');
      const counts: number[] = [];

      for (const name of ['ghost', 'admin', 'locked']) {
        spy.mockClear();
        const res = await login(name, 'wrong-password');
        expect(res.statusCode).toBe(401);
        counts.push(spy.mock.calls.length);
      }

      expect(counts).toEqual([1, 1, 1]);
    });
  });

  describe('login name matching (AC-2, AC-3)', () => {
    it('signs in by email ignoring case and surrounding spaces', async () => {
      insertUser(dbInstance, { username: 'admin', email: 'admin@dsm.local' });

      const res = await login(' ADMIN@DSM.LOCAL ', DEFAULT_TEST_PASSWORD);

      expect(res.statusCode).toBe(200);
      expect(res.json().user.username).toBe('admin');
    });

    it('does not match a username in another case', async () => {
      insertUser(dbInstance, { username: 'admin' });

      const res = await login('Admin', DEFAULT_TEST_PASSWORD);

      expect(res.statusCode).toBe(401);
      expect(res.json().errorCode).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('refuses an email held by two accounts as wrong credentials', async () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbInstance);
      const first = insertUser(dbInstance, { username: 'first', email: 'x@y.com' });
      insertUser(dbInstance, { username: 'second', email: 'x@y.com' });

      const res = await login('x@y.com', first.password);

      expect(res.statusCode).toBe(401);
      expect(res.json().errorCode).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('still signs in each account of a shared email by its username', async () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbInstance);
      const first = insertUser(dbInstance, { username: 'first', email: 'x@y.com' });
      const second = insertUser(dbInstance, { username: 'second', email: 'x@y.com' });

      expect((await login('first', first.password)).statusCode).toBe(200);
      expect((await login('second', second.password)).statusCode).toBe(200);
    });
  });
});
