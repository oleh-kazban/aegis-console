import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { operatorListResponseSchema, operatorPasswordResponseSchema } from '@aegis/api-contracts';
import {
  configEditLocks,
  type DatabaseInstance,
  initDatabase,
  serverConfigRevisions,
  sessions,
  users,
} from '@aegis/database';

import { type SignedSession, signSession } from '../__fixtures__/session-token';
import { DEFAULT_TEST_PASSWORD, insertUser } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const BASE = '/api/v1/operators';

describe('Operator routes (/api/v1/operators)', () => {
  let app: FastifyInstance;
  let dbi: DatabaseInstance;
  let root: SignedSession;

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
    root = signSession(app, { role: 'root', username: 'owner' });
  });

  afterEach(async () => {
    await app.close();
    dbi.close();
  });

  type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
  const call = (method: Method, url: string, payload?: object, token = root.accessToken) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
  const login = (usernameOrEmail: string, password = DEFAULT_TEST_PASSWORD) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { usernameOrEmail, password },
    });
  const refresh = (refreshToken: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken } });
  const me = (token: string) => call('GET', '/api/v1/auth/me', undefined, token);
  const userRow = (id: string) => dbi.db.select().from(users).where(eq(users.id, id)).get();
  const sessionIds = (userId: string) =>
    dbi.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, userId))
      .all()
      .map(s => s.id)
      .sort();
  const addAdmin = (username = 'helper', extra: { disabled?: boolean } = {}) =>
    insertUser(dbi, { username, ...extra });
  const signedInAdmin = (username = 'helper') => {
    const admin = addAdmin(username);
    return { admin, session: signSession(app, { sub: admin.id }) };
  };

  /** Every route that takes an account id. */
  const targeted = (id: string): [Method, string, object?][] => [
    ['PATCH', `${BASE}/${id}`, { disabled: true }],
    ['POST', `${BASE}/${id}/reset-password`],
    ['GET', `${BASE}/${id}/sessions`],
    ['DELETE', `${BASE}/${id}/sessions/${UNKNOWN_ID}`],
    ['POST', `${BASE}/${id}/revoke-sessions`],
    ['DELETE', `${BASE}/${id}`],
  ];

  describe('list (AC-1, AC-17)', () => {
    it('lists root first, then admins by username ignoring case, and no setup account', async () => {
      addAdmin('zed');
      addAdmin('Bob');
      addAdmin('amy');
      insertUser(dbi, { username: 'setup-abc', role: 'setup' });

      const res = await call('GET', BASE);

      expect(res.statusCode).toBe(200);
      const { operators } = operatorListResponseSchema.parse(res.json());
      expect(operators.map(o => o.username)).toEqual(['owner', 'amy', 'Bob', 'zed']);
    });

    it('returns the listed fields only, with no hash or email', async () => {
      insertUser(dbi, { username: 'helper', email: 'h@dsm.local', disabled: true });

      const res = await call('GET', BASE);

      const helper = res.json().operators[1];
      expect(helper).toEqual({
        id: expect.any(String),
        username: 'helper',
        displayName: null,
        role: 'admin',
        disabled: true,
        mustChangePassword: false,
        createdAt: expect.any(String),
        lastLoginAt: null,
      });
    });
  });

  describe('create (AC-4, AC-5, AC-6)', () => {
    it('creates an active admin with a temporary password that signs in', async () => {
      const res = await call('POST', BASE, { username: 'helper' });

      expect(res.statusCode).toBe(200);
      const body = operatorPasswordResponseSchema.parse(res.json());
      expect(body.operator).toMatchObject({
        username: 'helper',
        role: 'admin',
        disabled: false,
        mustChangePassword: true,
      });
      expect(userRow(body.operator.id)?.passwordHash).not.toContain(body.temporaryPassword);
      const signIn = await login('helper', body.temporaryPassword);
      expect(signIn.statusCode).toBe(200);
      expect(signIn.json().user.mustChangePassword).toBe(true);
    });

    it('never returns the temporary password again', async () => {
      const { temporaryPassword } = (await call('POST', BASE, { username: 'helper' })).json();

      const list = await call('GET', BASE);

      expect(list.body).not.toContain(temporaryPassword);
    });

    it.each(['', 'ab', 'a'.repeat(33), 'has space', 'bad!name'])(
      'rejects the username %j with a field error and creates nothing',
      async username => {
        const res = await call('POST', BASE, { username });

        expect(res.statusCode).toBe(400);
        expect(res.json().fieldErrors.username).toBeDefined();
        expect(dbi.db.select().from(users).all()).toHaveLength(1);
      },
    );

    it.each(['abc', 'a'.repeat(32), 'a.b_c-9'])('accepts the username %j', async username => {
      expect((await call('POST', BASE, { username })).statusCode).toBe(200);
    });

    it.each(['helper', 'HELPER', 'Owner'])(
      'refuses the taken username %j with 409 under the field',
      async username => {
        addAdmin('Helper');

        const res = await call('POST', BASE, { username });

        expect(res.statusCode).toBe(409);
        expect(res.json().errorCode).toBe('AUTH_USERNAME_TAKEN');
        expect(res.json().fieldErrors.username.code).toBe('AUTH_USERNAME_TAKEN');
      },
    );

    it('creates only one account for two parallel requests that differ in case', async () => {
      const results = await Promise.all(
        ['Alex', 'alex'].map(username => call('POST', BASE, { username })),
      );

      expect(results.map(r => r.statusCode).sort()).toEqual([200, 409]);
      expect(dbi.db.select().from(users).all()).toHaveLength(2);
    });
  });

  describe('refusals (AC-3)', () => {
    it('refuses every action on the root account and changes nothing', async () => {
      const before = { row: userRow(root.userId), sids: sessionIds(root.userId) };

      for (const [method, url, payload] of targeted(root.userId)) {
        const res = await call(method, url, payload);
        expect(res.statusCode, `${method} ${url}`).toBe(409);
        expect(res.json().errorCode, `${method} ${url}`).toBe('OPERATOR_ROOT_PROTECTED');
        expect(res.json().sessions, `${method} ${url}`).toBeUndefined();
      }

      expect({ row: userRow(root.userId), sids: sessionIds(root.userId) }).toEqual(before);
    });

    it.each([
      ['an unknown id', () => UNKNOWN_ID],
      ['a setup account', () => insertUser(dbi, { role: 'setup' }).id],
    ])('answers 404 OPERATOR_NOT_FOUND for %s on every route', async (_name, id) => {
      for (const [method, url, payload] of targeted(id())) {
        const res = await call(method, url, payload);
        expect(res.statusCode, `${method} ${url}`).toBe(404);
        expect(res.json().errorCode, `${method} ${url}`).toBe('OPERATOR_NOT_FOUND');
      }
    });

    it('answers 400 for a malformed account id on every route', async () => {
      for (const [method, url, payload] of targeted('not-a-uuid')) {
        const res = await call(method, url, payload);
        expect(res.statusCode, `${method} ${url}`).toBe(400);
      }
    });

    it('answers 400 for a malformed session id', async () => {
      const res = await call('DELETE', `${BASE}/${addAdmin().id}/sessions/nope`);

      expect(res.statusCode).toBe(400);
    });

    it.each([{}, { disabled: 'yes' }])('answers 400 for the update body %j', async body => {
      const admin = addAdmin();

      const res = await call('PATCH', `${BASE}/${admin.id}`, body);

      expect(res.statusCode).toBe(400);
      expect(userRow(admin.id)?.disabled).toBe(false);
    });
  });

  describe('disable and enable (AC-11, AC-12, AC-13)', () => {
    const setDisabled = (id: string, disabled: boolean) =>
      call('PATCH', `${BASE}/${id}`, { disabled });

    it('ends the sessions, so the next request and refresh get 401', async () => {
      const { admin, session } = signedInAdmin();

      const res = await setDisabled(admin.id, true);

      expect(res.statusCode).toBe(200);
      expect(res.json().operator.disabled).toBe(true);
      expect(sessionIds(admin.id)).toEqual([]);
      expect((await me(session.accessToken)).statusCode).toBe(401);
      expect((await refresh(session.refreshToken)).statusCode).toBe(401);
    });

    it('refuses a live session of a disabled account from the stored state (NFR-1)', async () => {
      const { admin, session } = signedInAdmin();
      dbi.db.update(users).set({ disabled: true }).where(eq(users.id, admin.id)).run();

      expect((await me(session.accessToken)).json().errorCode).toBe('AUTH_SESSION_INVALID');
      expect((await refresh(session.refreshToken)).json().errorCode).toBe('AUTH_SESSION_EXPIRED');
    });

    it('answers a disabled sign-in like wrong credentials and creates no session', async () => {
      const admin = addAdmin('helper', { disabled: true });

      const right = await login('helper');
      const wrong = await login('helper', 'Wrong-Pass-9!');

      expect(right.statusCode).toBe(401);
      expect(right.json().errorCode).toBe('AUTH_INVALID_CREDENTIALS');
      expect(right.json().message).toBe(wrong.json().message);
      expect(sessionIds(admin.id)).toEqual([]);
    });

    it('lets an enabled account sign in with the same password, without the old sessions', async () => {
      const { admin, session } = signedInAdmin();
      await setDisabled(admin.id, true);

      const res = await setDisabled(admin.id, false);

      expect(res.json().operator.disabled).toBe(false);
      expect((await me(session.accessToken)).statusCode).toBe(401);
      expect((await login('helper')).statusCode).toBe(200);
    });

    it('keeps a temporary password temporary after disable and enable', async () => {
      const admin = insertUser(dbi, { username: 'helper', mustChangePassword: true });
      await setDisabled(admin.id, true);

      await setDisabled(admin.id, false);

      expect((await login('helper')).json().user.mustChangePassword).toBe(true);
    });

    it('succeeds and ends nothing when an active account is enabled', async () => {
      const { admin, session } = signedInAdmin();

      const res = await setDisabled(admin.id, false);

      expect(res.statusCode).toBe(200);
      expect(sessionIds(admin.id)).toEqual([session.sid]);
    });

    it('succeeds when a disabled account is disabled again', async () => {
      const admin = addAdmin('helper', { disabled: true });

      const res = await setDisabled(admin.id, true);

      expect(res.statusCode).toBe(200);
      expect(res.json().operator.disabled).toBe(true);
    });
  });

  describe('password reset (AC-14)', () => {
    const reset = (id: string) => call('POST', `${BASE}/${id}/reset-password`);

    it('replaces the password, ends the sessions and forces the change', async () => {
      const { admin, session } = signedInAdmin();

      const res = await reset(admin.id);

      expect(res.statusCode).toBe(200);
      const { temporaryPassword, operator } = operatorPasswordResponseSchema.parse(res.json());
      expect(operator.mustChangePassword).toBe(true);
      expect(sessionIds(admin.id)).toEqual([]);
      expect((await me(session.accessToken)).statusCode).toBe(401);
      expect((await login('helper')).statusCode).toBe(401);
      expect((await login('helper', temporaryPassword)).json().user.mustChangePassword).toBe(true);
    });

    it('clears the sign-in delay of the account', async () => {
      const admin = addAdmin();
      for (let i = 0; i < 5; i++) await login('helper', 'Wrong-Pass-9!');
      expect((await login('helper')).statusCode).toBe(429);

      const { temporaryPassword } = (await reset(admin.id)).json();

      expect((await login('helper', temporaryPassword)).statusCode).toBe(200);
    });

    it('leaves a disabled account disabled', async () => {
      const admin = addAdmin('helper', { disabled: true });

      const res = await reset(admin.id);

      expect(res.json().operator.disabled).toBe(true);
      expect((await login('helper', res.json().temporaryPassword)).statusCode).toBe(401);
    });
  });

  describe('sessions of an admin (AC-19, AC-20)', () => {
    const list = (id: string) => call('GET', `${BASE}/${id}/sessions`);
    const end = (id: string, sid: string) => call('DELETE', `${BASE}/${id}/sessions/${sid}`);
    const setRow = (sid: string, values: Partial<typeof sessions.$inferInsert>) =>
      dbi.db.update(sessions).set(values).where(eq(sessions.id, sid)).run();

    it('lists unexpired sessions, most recently active first, none current', async () => {
      const admin = addAdmin();
      const [older, newer, expired] = [1, 2, 3].map(() => signSession(app, { sub: admin.id }));
      setRow(older.sid, { lastActiveAt: new Date(Date.now() - 3_600_000) });
      setRow(expired.sid, { expiresAt: new Date(Date.now() - 1_000) });

      const res = await list(admin.id);

      expect(res.statusCode).toBe(200);
      expect(res.json().totalCount).toBe(2);
      expect(res.json().sessions.map((s: { id: string }) => s.id)).toEqual([newer.sid, older.sid]);
      expect(res.json().sessions.every((s: { isCurrent: boolean }) => !s.isCurrent)).toBe(true);
    });

    it('returns no refresh token identifier', async () => {
      const { admin, session } = signedInAdmin();

      const res = await list(admin.id);

      expect(Object.keys(res.json().sessions[0]).sort()).toEqual([
        'createdAt',
        'deviceSummary',
        'expiresAt',
        'id',
        'ipAddress',
        'isCurrent',
        'lastActiveAt',
        'userAgent',
      ]);
      expect(res.body).not.toContain(session.jti);
    });

    it('returns an empty list for an admin who never signed in', async () => {
      const res = await list(addAdmin().id);

      expect(res.json()).toEqual({ sessions: [], totalCount: 0 });
    });

    it('ends one session and keeps the others', async () => {
      const { admin, session } = signedInAdmin();
      const other = signSession(app, { sub: admin.id });

      const res = await end(admin.id, session.sid);

      expect(res.statusCode).toBe(204);
      expect((await me(session.accessToken)).statusCode).toBe(401);
      expect((await refresh(session.refreshToken)).statusCode).toBe(401);
      expect((await me(other.accessToken)).statusCode).toBe(200);
    });

    it.each([
      ['an unknown session', () => UNKNOWN_ID],
      ['a session of another account', () => signedInAdmin('other').session.sid],
      ['the root session', () => root.sid],
    ])('answers 404 AUTH_SESSION_NOT_FOUND for %s and ends nothing', async (_name, sid) => {
      const { admin } = signedInAdmin();
      const target = sid();
      const before = dbi.db.select().from(sessions).all();

      const res = await end(admin.id, target);

      expect(res.statusCode).toBe(404);
      expect(res.json().errorCode).toBe('AUTH_SESSION_NOT_FOUND');
      expect(dbi.db.select().from(sessions).all()).toEqual(before);
    });
  });

  describe('revoke all sessions (AC-15)', () => {
    const revoke = (id: string) => call('POST', `${BASE}/${id}/revoke-sessions`);

    it('ends every session of the account only, and keeps password and status', async () => {
      const { admin } = signedInAdmin();
      signSession(app, { sub: admin.id });
      const before = userRow(admin.id);

      const res = await revoke(admin.id);

      expect(res.statusCode).toBe(204);
      expect(sessionIds(admin.id)).toEqual([]);
      expect(sessionIds(root.userId)).toEqual([root.sid]);
      expect(userRow(admin.id)).toEqual(before);
    });

    it('succeeds when there are no sessions', async () => {
      expect((await revoke(addAdmin().id)).statusCode).toBe(204);
    });
  });

  describe('delete (AC-16)', () => {
    const remove = (id: string) => call('DELETE', `${BASE}/${id}`);

    const seedLockAndRevision = (userId: string) => {
      const now = Date.now();
      dbi.sqlite
        .prepare(
          `INSERT INTO servers (id, name, status, install_path, profile_path, mission_path,
             game_port, query_port, rcon_port, is_default, created_at, updated_at)
           VALUES ('srv', 'S', 'stopped', 'C:\\s', 'profiles', 'm', 2302, 27016, 2310, 0, ?, ?)`,
        )
        .run(now, now);
      dbi.db
        .insert(configEditLocks)
        .values({
          serverId: 'srv',
          fileKind: 'server-dz',
          sessionToken: 'tab',
          userId,
          acquiredAt: new Date(now),
          expiresAt: new Date(now + 60_000),
        })
        .run();
      dbi.db
        .insert(serverConfigRevisions)
        .values({
          id: 'rev',
          serverId: 'srv',
          fileKind: 'server-dz',
          content: 'c',
          contentHash: 'h',
          source: 'editor',
          userId,
          createdAt: new Date(now),
        })
        .run();
    };

    it('removes the account with its sessions and password', async () => {
      const { admin, session } = signedInAdmin();

      const res = await remove(admin.id);

      expect(res.statusCode).toBe(204);
      expect(userRow(admin.id)).toBeUndefined();
      expect(sessionIds(admin.id)).toEqual([]);
      expect((await me(session.accessToken)).statusCode).toBe(401);
      expect((await login('helper')).statusCode).toBe(401);
    });

    it('releases the config edit lock and keeps revisions with no author', async () => {
      const admin = addAdmin();
      seedLockAndRevision(admin.id);

      await remove(admin.id);

      expect(dbi.db.select().from(configEditLocks).all()).toEqual([]);
      expect(dbi.db.select().from(serverConfigRevisions).all()).toMatchObject([
        { id: 'rev', userId: null },
      ]);
    });

    it('frees the username for a new account', async () => {
      await remove(addAdmin().id);

      expect((await call('POST', BASE, { username: 'helper' })).statusCode).toBe(200);
    });
  });
});
