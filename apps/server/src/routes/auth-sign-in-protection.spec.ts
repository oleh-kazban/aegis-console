import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import nodeCrypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiErrorResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, sessions, users } from '@aegis/database';

import {
  DEFAULT_TEST_PASSWORD,
  dropEmailIndex,
  insertUser,
  legacyPasswordHash,
} from '../__fixtures__/users';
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

describe('Password hash upgrade on sign-in (R-HASH-2, R-HASH-3)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let lines: string[];

  beforeEach(async () => {
    lines = [];
    dbInstance = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'info',
      }),
      db: dbInstance,
      logStream: { write: line => lines.push(line) },
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    dbInstance.close();
  });

  const login = (usernameOrEmail: string, password: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { usernameOrEmail, password },
    });
  const storedHash = (id: string) =>
    dbInstance.db.select().from(users).where(eq(users.id, id)).get()?.passwordHash;

  it('signs in a legacy row and upgrades its hash', async () => {
    const legacy = legacyPasswordHash(DEFAULT_TEST_PASSWORD);
    const user = insertUser(dbInstance, { username: 'admin', passwordHash: legacy });

    const res = await login('admin', DEFAULT_TEST_PASSWORD);

    expect(res.statusCode).toBe(200);
    expect(storedHash(user.id)).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect((await login('admin', DEFAULT_TEST_PASSWORD)).statusCode).toBe(200);
  });

  it('signs in and logs a warning with only the user id when the hash write fails', async () => {
    const legacy = legacyPasswordHash(DEFAULT_TEST_PASSWORD);
    const user = insertUser(dbInstance, { username: 'admin', passwordHash: legacy });
    dbInstance.sqlite.exec(
      `CREATE TRIGGER block_hash_update BEFORE UPDATE OF password_hash ON users
       BEGIN SELECT RAISE(ABORT, 'blocked'); END`,
    );

    const res = await login('admin', DEFAULT_TEST_PASSWORD);

    expect(res.statusCode).toBe(200);
    expect(storedHash(user.id)).toBe(legacy);
    const text = lines.join('');
    const warn = lines
      .map(line => JSON.parse(line) as Record<string, unknown>)
      .find(entry => entry.msg === 'Password hash upgrade failed');
    expect(warn).toMatchObject({ userId: user.id });
    expect(text).not.toContain(DEFAULT_TEST_PASSWORD);
    expect(text).not.toContain(legacy);
  });
});

describe('Sign-in log (R-LOG-1, R-LOG-2)', () => {
  const T0 = 1_700_000_000_000;
  const CLIENT = '192.0.2.77';
  const OTHER_CLIENT = '192.0.2.78';
  const WRONG_PASSWORD = 'wrong-password-canary-7731';
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let lines: string[];

  beforeEach(async () => {
    lines = [];
    dbInstance = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'info',
      }),
      db: dbInstance,
      loginGuard: new LoginAttemptGuard({ now: () => T0 }),
      logStream: { write: line => lines.push(line) },
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    dbInstance.close();
  });

  const login = (usernameOrEmail: string, password: string, remoteAddress = CLIENT) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress,
      payload: { password, usernameOrEmail },
    });
  const entries = () => lines.map(line => JSON.parse(line) as Record<string, unknown>);
  const warns = () => entries().filter(entry => entry.level === 40);
  const failTimes = async (name: string, times: number, remoteAddress = CLIENT) => {
    for (let i = 0; i < times; i++) {
      expect((await login(name, WRONG_PASSWORD, remoteAddress)).statusCode).toBe(401);
    }
  };

  it('logs one warn line for a wrong password', async () => {
    insertUser(dbInstance, { username: 'admin' });

    await login('admin', WRONG_PASSWORD);

    expect(warns()).toHaveLength(1);
    expect(warns()[0]).toMatchObject({
      event: 'sign_in_failed',
      usernameOrEmail: 'admin',
      ip: CLIENT,
      reason: 'wrong_password',
      msg: 'Sign-in failed',
    });
  });

  it('logs one warn line for an unknown user', async () => {
    await login('ghost', WRONG_PASSWORD);

    expect(warns()).toHaveLength(1);
    expect(warns()[0]).toMatchObject({
      event: 'sign_in_failed',
      usernameOrEmail: 'ghost',
      ip: CLIENT,
      reason: 'unknown_user',
      msg: 'Sign-in failed',
    });
  });

  it('logs the name with the guard 429 as too_many_attempts, one line per refusal', async () => {
    insertUser(dbInstance, { username: 'admin' });
    await failTimes('admin', 5);
    lines.length = 0;

    const res = await login('admin', WRONG_PASSWORD);

    expect(res.statusCode).toBe(429);
    expect(warns()).toHaveLength(1);
    expect(warns()[0]).toMatchObject({
      event: 'sign_in_failed',
      usernameOrEmail: 'admin',
      ip: CLIENT,
      reason: 'too_many_attempts',
      msg: 'Sign-in failed',
    });
  });

  it('logs the plugin 429 with address, method and route only', async () => {
    // Ten different names stay under the per-name guard; the eleventh hits the per-address limit.
    for (let i = 0; i < 10; i++) {
      expect((await login(`ghost-${i}`, WRONG_PASSWORD)).statusCode).toBe(401);
    }
    lines.length = 0;

    const res = await login('ghost-late', WRONG_PASSWORD);

    expect(res.statusCode).toBe(429);
    expect(res.json().errorCode).toBe('AUTH_RATE_LIMIT_EXCEEDED');
    expect(warns()).toHaveLength(1);
    const [entry] = warns();
    expect(entry).toMatchObject({
      event: 'rate_limited',
      ip: CLIENT,
      method: 'POST',
      route: '/api/v1/auth/login',
      msg: 'Rate limit hit',
    });
    expect(entry).not.toHaveProperty('usernameOrEmail');
    expect(entry).not.toHaveProperty('reason');
  });

  it('writes no password, token or hash to the log', async () => {
    const admin = insertUser(dbInstance, { username: 'admin' });
    const stored = dbInstance.db.select().from(users).where(eq(users.id, admin.id)).get();
    await failTimes('admin', 2);
    await failTimes('ghost', 1);
    const ok = await login('admin', DEFAULT_TEST_PASSWORD);
    const { accessToken, refreshToken } = ok.json();
    await failTimes('admin', 5, OTHER_CLIENT);
    await login('admin', WRONG_PASSWORD, OTHER_CLIENT);

    const text = lines.join('');

    expect(ok.statusCode).toBe(200);
    expect(stored?.passwordHash).toBeTruthy();
    expect(text).not.toContain(WRONG_PASSWORD);
    expect(text).not.toContain(DEFAULT_TEST_PASSWORD);
    expect(text).not.toContain(accessToken);
    expect(text).not.toContain(refreshToken);
    expect(text).not.toContain(stored?.passwordHash ?? '');
    expect(text).not.toContain('"password"');
  });

  it('cuts a name over 100 characters and keeps one of exactly 100', async () => {
    const exact = 'e'.repeat(100);
    const long = `${'x'.repeat(100)}TAIL-MARKER`;

    await login(exact, WRONG_PASSWORD);
    await login(long, WRONG_PASSWORD, OTHER_CLIENT);

    const [first, second] = warns();
    expect(first?.usernameOrEmail).toBe(exact);
    expect(second?.usernameOrEmail).toBe('x'.repeat(100));
    expect(lines.join('')).not.toContain('TAIL-MARKER');
  });

  it('answers unknown user and wrong password with byte-identical 401 bodies', async () => {
    insertUser(dbInstance, { username: 'admin' });

    const wrong = await login('admin', WRONG_PASSWORD);
    const unknown = await login('ghost', WRONG_PASSWORD, OTHER_CLIENT);

    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('answers a delayed unknown user and a delayed wrong password with identical 429 bodies', async () => {
    insertUser(dbInstance, { username: 'admin' });
    await failTimes('admin', 5);
    await failTimes('ghost', 5, OTHER_CLIENT);

    const known = await login('admin', WRONG_PASSWORD);
    const unknown = await login('ghost', WRONG_PASSWORD, OTHER_CLIENT);

    expect(known.statusCode).toBe(429);
    expect(unknown.statusCode).toBe(429);
    expect(unknown.body).toEqual(known.body);
    expect(unknown.headers['retry-after']).toBe(known.headers['retry-after']);
  });
});
