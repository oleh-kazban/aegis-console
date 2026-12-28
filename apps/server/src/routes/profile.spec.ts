import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiErrorResponseSchema } from '@aegis/api-contracts';
import * as database from '@aegis/database';
import { type DatabaseInstance, initDatabase, sessions, verifyPassword } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { DEFAULT_TEST_PASSWORD, insertUser } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

// Passes through; one test changes the database between the password check and the update.
vi.mock('@aegis/database', async importOriginal => {
  const actual = await importOriginal<typeof database>();
  return { ...actual, hashPassword: vi.fn(actual.hashPassword) };
});

describe('Profile Routes (/api/v1/profile & /api/v1/auth/profile)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let userAccessToken: string;
  let userSid: string;
  let userId: string;

  beforeAll(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    const config = loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
    });

    app = buildApp({
      config,
      db: dbInstance,
    });

    await app.ready();

    // Sign in as an admin inserted by the spec to obtain a token with a stateful session
    const admin = insertUser(dbInstance, { username: 'admin', role: 'admin' });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: admin.credentials,
    });

    expect(loginRes.statusCode).toBe(200);
    const loginBody = loginRes.json();
    userAccessToken = loginBody.accessToken;
    userId = loginBody.user.id;

    const payload = app.jwt.decode<{ sid: string }>(userAccessToken);
    userSid = payload?.sid ?? '';
    expect(userSid).toBeTruthy();
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  describe('GET /api/v1/profile', () => {
    it('returns 200 and operator profile for authenticated user', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.id).toBe(userId);
      expect(body.username).toBe('admin');
      expect(body.role).toBe('admin');
      expect(body.timezone).toBe('UTC');
      expect(body.timeFormat).toBe('24h');
      expect(body.createdAt).toBeDefined();
    });

    it('returns 401 when unauthenticated', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/profile',
      });

      expect(response.statusCode).toBe(401);
      const body = response.json();
      expect(apiErrorResponseSchema.safeParse(body).success).toBe(true);
      expect(body.errorCode).toBe('AUTH_TOKEN_MISSING_OR_INVALID');
    });

    it('falls back to null for optional fields when database contains null values', async () => {
      // Set email, display_name, and last_login_at to NULL directly via SQLite
      dbInstance.sqlite
        .prepare(
          'UPDATE users SET display_name = NULL, email = NULL, last_login_at = NULL WHERE id = ?',
        )
        .run(userId);

      const getRes = await app.inject({
        method: 'GET',
        url: '/api/v1/profile',
        headers: { authorization: `Bearer ${userAccessToken}` },
      });

      expect(getRes.statusCode).toBe(200);
      const getBody = getRes.json();
      expect(getBody.displayName).toBeNull();
      expect(getBody.email).toBeNull();
      expect(getBody.lastLoginAt).toBeNull();

      // Set non-null last_login_at and test PATCH response with displayName null and non-null last_login_at
      dbInstance.sqlite
        .prepare('UPDATE users SET last_login_at = ?, display_name = NULL WHERE id = ?')
        .run(Date.now(), userId);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: { authorization: `Bearer ${userAccessToken}` },
        payload: { email: 'fallback@dsm.local' },
      });

      expect(patchRes.statusCode).toBe(200);
      const patchBody = patchRes.json();
      expect(patchBody.displayName).toBeNull();
      expect(patchBody.email).toBe('fallback@dsm.local');
      expect(patchBody.lastLoginAt).toBeDefined();
    });

    it('returns 401 when token subject does not exist in database', async () => {
      const ghostToken = signSession(app, {
        sub: '99999999-9999-9999-9999-999999999999',
        withoutUser: true,
      }).accessToken;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${ghostToken}`,
        },
      });

      expect(response.statusCode).toBe(401);
      const body = response.json();
      expect(body.errorCode).toBe('AUTH_USER_NOT_FOUND');
    });
  });

  describe('PATCH /api/v1/profile', () => {
    it('updates displayName, email, timezone, and timeFormat successfully', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          displayName: 'Lead Operator',
          email: 'operator@dsm.local',
          timezone: 'America/New_York',
          timeFormat: '12h',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.displayName).toBe('Lead Operator');
      expect(body.email).toBe('operator@dsm.local');
      expect(body.timezone).toBe('America/New_York');
      expect(body.timeFormat).toBe('12h');
    });

    it('clears email when set to empty string', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          email: '',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.email).toBeNull();
    });

    it('accepts empty update object as a no-op update', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {},
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.username).toBe('admin');
    });

    it('rejects invalid email with 400 VALIDATION_FAILED', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          email: 'not-a-valid-email',
        },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.errorCode).toBe('VALIDATION_FAILED');
    });

    it('rejects unrecognized IANA timezone with 400 VALIDATION_FAILED', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          timezone: 'Mars/Olympus_Mons',
        },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.errorCode).toBe('VALIDATION_FAILED');
      expect(body.message).toContain('Invalid IANA timezone identifier');
      expect(body.fieldErrors.timezone.code).toBe('INVALID_VALUE');
    });

    it('enforces GUARD-03: username and role cannot be mutated', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          displayName: 'Legit Operator',
          username: 'hacked_admin',
          role: 'viewer',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.displayName).toBe('Legit Operator');
      expect(body.username).toBe('admin');
      expect(body.role).toBe('admin');

      // Verify directly in DB
      const dbUser = dbInstance.sqlite
        .prepare('SELECT username, role FROM users WHERE id = ?')
        .get(userId) as { username: string; role: string };
      expect(dbUser.username).toBe('admin');
      expect(dbUser.role).toBe('admin');
    });

    it('returns 401 when token subject does not exist in database during PATCH', async () => {
      const ghostToken = signSession(app, {
        sub: '99999999-9999-9999-9999-999999999998',
        withoutUser: true,
      }).accessToken;

      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        headers: {
          authorization: `Bearer ${ghostToken}`,
        },
        payload: { displayName: 'Ghost' },
      });

      expect(response.statusCode).toBe(401);
      const body = response.json();
      expect(body.errorCode).toBe('AUTH_USER_NOT_FOUND');
    });

    it('returns 401 if user is missing immediately after update in PATCH', async () => {
      // Create a dedicated user to avoid mutating admin
      const tempUserId = 'temp-trigger-user-uuid';
      const now = new Date();
      dbInstance.sqlite
        .prepare(
          `
        INSERT INTO users (id, username, password_hash, role, timezone, time_format, created_at)
        VALUES (?, 'triggeruser', 'dummyhash', 'admin', 'UTC', '24h', ?)
      `,
        )
        .run(tempUserId, now.getTime());

      const tempToken = signSession(app, { sub: tempUserId }).accessToken;

      // Create a temporary BEFORE UPDATE trigger that deletes the user
      dbInstance.sqlite.exec(`
        CREATE TRIGGER delete_user_on_update
        BEFORE UPDATE ON users
        FOR EACH ROW
        WHEN NEW.id = '${tempUserId}'
        BEGIN
          DELETE FROM users WHERE id = '${tempUserId}';
        END;
      `);

      try {
        const response = await app.inject({
          method: 'PATCH',
          url: '/api/v1/profile',
          headers: {
            authorization: `Bearer ${tempToken}`,
          },
          payload: { displayName: 'Will disappear' },
        });

        expect(response.statusCode).toBe(401);
        const body = response.json();
        expect(body.errorCode).toBe('AUTH_USER_NOT_FOUND');
      } finally {
        dbInstance.sqlite.exec('DROP TRIGGER IF EXISTS delete_user_on_update;');
      }
    });
  });

  describe('POST /api/v1/profile/change-password', () => {
    it('rejects payload when password confirmation does not match', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/profile/change-password',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          currentPassword: DEFAULT_TEST_PASSWORD,
          newPassword: 'newSuperPassword1!',
          confirmPassword: 'differentPassword2@',
        },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.errorCode).toBe('VALIDATION_FAILED');
      expect(body.fieldErrors?.confirmPassword).toBeDefined();
    });

    it('rejects passwords failing complexity rules or containing whitespace', async () => {
      // Test missing number
      const passWithoutDigits = 'AllLettersSpecial!';
      const resNoNumber = await app.inject({
        method: 'POST',
        url: '/api/v1/profile/change-password',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          currentPassword: DEFAULT_TEST_PASSWORD,
          newPassword: passWithoutDigits,
          confirmPassword: passWithoutDigits,
        },
      });

      expect(resNoNumber.statusCode).toBe(400);
      expect(resNoNumber.json().message).toContain('Password must contain at least 1 number');

      // Test containing whitespace
      const resWhitespace = await app.inject({
        method: 'POST',
        url: '/api/v1/profile/change-password',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          currentPassword: DEFAULT_TEST_PASSWORD,
          newPassword: 'Str0ng! Pass1',
          confirmPassword: 'Str0ng! Pass1',
        },
      });

      expect(resWhitespace.statusCode).toBe(400);
      expect(resWhitespace.json().message).toContain('Whitespace is not permitted in passwords');
    });

    it('enforces GUARD-01: wrong currentPassword refuses mutation with 400 AUTH_PASSWORD_MISMATCH', async () => {
      const beforeUser = dbInstance.sqlite
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get(userId) as { password_hash: string };

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/profile/change-password',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          currentPassword: 'wrong-current-password',
          newPassword: 'validNewPassword1!',
          confirmPassword: 'validNewPassword1!',
        },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.errorCode).toBe('AUTH_PASSWORD_MISMATCH');
      expect(body.fieldErrors.currentPassword.code).toBe('AUTH_PASSWORD_MISMATCH');

      // Assert zero mutation to password hash
      const afterUser = dbInstance.sqlite
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get(userId) as { password_hash: string };
      expect(afterUser.password_hash).toBe(beforeUser.password_hash);
    });

    it('rotates password, updates DB hash, and revokes other sessions', async () => {
      // Create a secondary remote session for the same user
      const remoteSid = 'remote-device-session-uuid';
      const now = new Date();
      dbInstance.db
        .insert(sessions)
        .values({
          id: remoteSid,
          userId,
          userAgent: 'Mobile Safari on iOS',
          ipAddress: '127.0.0.1',
          lastActiveAt: now,
          createdAt: now,
          expiresAt: new Date(now.getTime() + 86400000),
        })
        .run();

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/profile/change-password',
        headers: {
          authorization: `Bearer ${userAccessToken}`,
        },
        payload: {
          currentPassword: DEFAULT_TEST_PASSWORD,
          newPassword: 'BrandNewSecurePassword123!',
          confirmPassword: 'BrandNewSecurePassword123!',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.success).toBe(true);

      // Verify new password verifies against stored hash
      const updatedUser = dbInstance.sqlite
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get(userId) as { password_hash: string };
      expect(verifyPassword('BrandNewSecurePassword123!', updatedUser.password_hash)).toBe(true);

      // Verify other session was automatically revoked while current session remained active (R-01)
      const remainingSessions = dbInstance.sqlite
        .prepare('SELECT id FROM sessions WHERE user_id = ?')
        .all(userId) as { id: string }[];
      const remainingIds = remainingSessions.map(s => s.id);
      expect(remainingIds).toContain(userSid);
      expect(remainingIds).not.toContain(remoteSid);
    });

    it('rejects a token without sid with 401 and leaves the password unchanged (AC-7)', async () => {
      const tokenWithoutSid = app.jwt.sign(
        { sub: userId, role: 'admin', type: 'access' } as never,
        { expiresIn: '15m' },
      );

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/profile/change-password',
        headers: {
          authorization: `Bearer ${tokenWithoutSid}`,
        },
        payload: {
          currentPassword: 'BrandNewSecurePassword123!',
          newPassword: 'EvenNewerSecurePassword456@',
          confirmPassword: 'EvenNewerSecurePassword456@',
        },
      });

      expect(response.statusCode).toBe(401);
      expect(response.json().errorCode).toBe('AUTH_SESSION_INVALID');
      const stored = dbInstance.sqlite
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get(userId) as { password_hash: string };
      expect(verifyPassword('BrandNewSecurePassword123!', stored.password_hash)).toBe(true);
    });

    it('returns 401 when token subject does not exist in database during change password', async () => {
      const ghostToken = signSession(app, {
        sub: '99999999-9999-9999-9999-999999999997',
        withoutUser: true,
      }).accessToken;

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/profile/change-password',
        headers: {
          authorization: `Bearer ${ghostToken}`,
        },
        payload: {
          currentPassword: DEFAULT_TEST_PASSWORD,
          newPassword: 'SomePassword123!',
          confirmPassword: 'SomePassword123!',
        },
      });

      expect(response.statusCode).toBe(401);
      const body = response.json();
      expect(body.errorCode).toBe('AUTH_USER_NOT_FOUND');
    });
  });
});

async function buildRoleApp() {
  const dbInstance = initDatabase({ dbPath: ':memory:' });
  const app = buildApp({
    config: loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
    }),
    db: dbInstance,
  });
  await app.ready();
  return { app, dbInstance };
}

describe.each(['/api/v1/profile', '/api/v1/auth/profile'])('role model on %s', prefix => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;

  beforeAll(async () => {
    ({ app, dbInstance } = await buildRoleApp());
  });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  it('GET and PATCH return the root role from the database (AC-11)', async () => {
    const { credentials } = insertUser(dbInstance, { role: 'root' });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: credentials,
    });
    const headers = { authorization: `Bearer ${login.json().accessToken}` };

    const get = await app.inject({ method: 'GET', url: prefix, headers });
    const patch = await app.inject({
      method: 'PATCH',
      url: prefix,
      headers,
      payload: { displayName: 'Root Operator' },
    });

    expect(get.statusCode).toBe(200);
    expect(get.json().role).toBe('root');
    expect(patch.statusCode).toBe(200);
    expect(patch.json().role).toBe('root');
  });

  it.each([
    ['GET', ''],
    ['PATCH', ''],
    ['POST', '/change-password'],
  ])('denies a setup token on %s %s (AC-5)', async (method, suffix) => {
    const token = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;

    const res = await app.inject({
      method: method as 'GET',
      url: `${prefix}${suffix}`,
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
  });
});

describe('Change of a temporary password (operator accounts AC-10)', () => {
  const TEMPORARY = DEFAULT_TEST_PASSWORD;
  const OWN = 'My-Own-Pass-42!';
  let app: FastifyInstance;
  let dbi: DatabaseInstance;
  let token: string;
  let otherSid: string;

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
    const user = insertUser(dbi, { username: 'helper', mustChangePassword: true });
    token = signSession(app, { sub: user.id }).accessToken;
    otherSid = signSession(app, { sub: user.id }).sid;
  });

  afterEach(async () => {
    await app.close();
    dbi.close();
  });

  const change = (currentPassword: string, newPassword: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/profile/change-password',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword, newPassword, confirmPassword: newPassword },
    });
  const get = (url: string) =>
    app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
  const login = (password: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { usernameOrEmail: 'helper', password },
    });

  it('lifts the restriction, keeps this session, ends the others and retires the password', async () => {
    const res = await change(TEMPORARY, OWN);

    expect(res.statusCode).toBe(200);
    expect((await get('/api/v1/profile')).statusCode).toBe(200);
    expect(
      dbi.db
        .select()
        .from(sessions)
        .all()
        .map(s => s.id),
    ).not.toContain(otherSid);
    expect((await login(TEMPORARY)).statusCode).toBe(401);
    expect((await login(OWN)).json().user.mustChangePassword).toBe(false);
  });

  it.each([
    ['a wrong current password', 'Wrong-Pass-9!', OWN, 'AUTH_PASSWORD_MISMATCH'],
    ['a rule violation', TEMPORARY, 'short', 'VALIDATION_FAILED'],
    ['an unchanged password', TEMPORARY, TEMPORARY, 'AUTH_PASSWORD_UNCHANGED'],
  ])('keeps the restriction after %s', async (_name, current, next, code) => {
    const res = await change(current, next);

    expect(res.statusCode).toBe(400);
    expect(res.json().errorCode).toBe(code);
    expect((await get('/api/v1/profile')).statusCode).toBe(403);
  });

  it('names the field of an unchanged password', async () => {
    const res = await change(TEMPORARY, TEMPORARY);

    expect(res.json().fieldErrors.newPassword.code).toBe('AUTH_PASSWORD_UNCHANGED');
  });

  it('loses to a reset that lands between the password check and the update (SR-2)', async () => {
    const newer = database.hashPassword('Host-Reset-9!');
    const own = database.hashPassword(OWN);
    // The route hashes the new password after the check and before the update.
    vi.mocked(database.hashPassword).mockImplementationOnce(() => {
      dbi.sqlite.prepare('UPDATE users SET password_hash = ?').run(newer);
      return own;
    });
    const before = dbi.db.select().from(sessions).all();

    const res = await change(TEMPORARY, OWN);

    expect(res.statusCode).toBe(401);
    expect(res.json().errorCode).toBe('AUTH_SESSION_INVALID');
    const stored = dbi.sqlite
      .prepare('SELECT password_hash, must_change_password FROM users')
      .all();
    expect(stored).toEqual([{ password_hash: newer, must_change_password: 1 }]);
    expect(before.map(s => s.id)).toContain(otherSid);
    expect(dbi.db.select().from(sessions).all()).toEqual(before);
  });
});
