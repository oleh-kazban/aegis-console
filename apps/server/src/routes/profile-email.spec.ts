import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { apiErrorResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { dropEmailIndex, insertUser } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

describe.each(['/api/v1/profile', '/api/v1/auth/profile'])('email on PATCH %s (AC-4)', prefix => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;

  beforeEach(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbInstance,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    dbInstance.close();
  });

  const storedEmail = (username: string) =>
    (
      dbInstance.sqlite.prepare('SELECT email FROM users WHERE username = ?').get(username) as {
        email: string | null;
      }
    ).email;
  const storedName = (username: string) =>
    (
      dbInstance.sqlite
        .prepare('SELECT display_name FROM users WHERE username = ?')
        .get(username) as { display_name: string | null }
    ).display_name;
  const patch = (userId: string, payload: Record<string, unknown>) =>
    app.inject({
      method: 'PATCH',
      url: prefix,
      headers: { authorization: `Bearer ${signSession(app, { sub: userId }).accessToken}` },
      payload,
    });

  it('stores the email in lower case and returns the stored value', async () => {
    const me = insertUser(dbInstance, { username: 'me' });

    const res = await patch(me.id, { email: 'Mixed.Case@Example.COM' });

    expect(res.statusCode).toBe(200);
    expect(res.json().email).toBe('mixed.case@example.com');
    expect(storedEmail('me')).toBe('mixed.case@example.com');
  });

  it('answers 409 AUTH_EMAIL_TAKEN with the field error email for an email another account holds', async () => {
    insertUser(dbInstance, { username: 'other', email: 'taken@example.com' });
    const me = insertUser(dbInstance, { username: 'me' });

    const res = await patch(me.id, { email: 'Taken@Example.com' });

    expect(res.statusCode).toBe(409);
    const body = res.json();
    expect(apiErrorResponseSchema.safeParse(body).success).toBe(true);
    expect(body.errorCode).toBe('AUTH_EMAIL_TAKEN');
    expect(body.fieldErrors.email.code).toBe('AUTH_EMAIL_TAKEN');
    expect(body.fieldErrors.email.message).toBeTruthy();
    expect(storedEmail('me')).toBeNull();
  });

  it('checks the application side when the unique index is absent and the holder has a legacy spelling', async () => {
    dropEmailIndex(dbInstance);
    insertUser(dbInstance, { username: 'other', email: '  Legacy@Example.com ' });
    const me = insertUser(dbInstance, { username: 'me' });

    const res = await patch(me.id, { email: 'legacy@example.com' });

    expect(res.statusCode).toBe(409);
    expect(res.json().errorCode).toBe('AUTH_EMAIL_TAKEN');
    expect(storedEmail('me')).toBeNull();
  });

  it('writes nothing, not even the other fields of the same request, when the email is taken', async () => {
    insertUser(dbInstance, { username: 'other', email: 'taken@example.com' });
    const me = insertUser(dbInstance, { username: 'me' });
    const row = () => dbInstance.sqlite.prepare("SELECT * FROM users WHERE username = 'me'").get();
    const before = row();

    const res = await patch(me.id, {
      displayName: 'Changed Name',
      email: 'taken@example.com',
      timezone: 'Europe/Berlin',
    });

    expect(res.statusCode).toBe(409);
    expect(row()).toEqual(before);
  });

  it('accepts setting an email the account already holds', async () => {
    const me = insertUser(dbInstance, { username: 'me', email: 'me@example.com' });

    const res = await patch(me.id, { email: 'me@example.com', displayName: 'Me' });

    expect(res.statusCode).toBe(200);
    expect(storedName('me')).toBe('Me');
  });

  it('does not rewrite a stored email that equals the sent one after normalization (P-1)', async () => {
    const me = insertUser(dbInstance, { username: 'me', email: 'Me@Example.com' });

    const res = await patch(me.id, { email: 'me@example.com', displayName: 'Me' });

    expect(res.statusCode).toBe(200);
    expect(storedEmail('me')).toBe('Me@Example.com');
  });

  it('does not recheck an unchanged email that legacy data shares with another account (P-1)', async () => {
    dropEmailIndex(dbInstance);
    insertUser(dbInstance, { username: 'other', email: 'dup@example.com' });
    const me = insertUser(dbInstance, { username: 'me', email: 'DUP@example.com' });

    const res = await patch(me.id, { email: 'dup@example.com', displayName: 'Still Saved' });

    expect(res.statusCode).toBe(200);
    expect(storedName('me')).toBe('Still Saved');
    expect(storedEmail('me')).toBe('DUP@example.com');
  });

  it('clears the email with an empty string or null', async () => {
    const me = insertUser(dbInstance, { username: 'me', email: 'me@example.com' });

    expect((await patch(me.id, { email: '' })).statusCode).toBe(200);
    expect(storedEmail('me')).toBeNull();

    dbInstance.sqlite.prepare("UPDATE users SET email = 'me@example.com'").run();
    expect((await patch(me.id, { email: null })).statusCode).toBe(200);
    expect(storedEmail('me')).toBeNull();
  });

  it('lets two accounts have no email', async () => {
    const one = insertUser(dbInstance, { username: 'one' });
    const two = insertUser(dbInstance, { username: 'two' });

    expect((await patch(one.id, { displayName: 'One' })).statusCode).toBe(200);
    expect((await patch(two.id, { displayName: 'Two' })).statusCode).toBe(200);
  });

  it('lets another account take an email after its holder cleared it', async () => {
    const holder = insertUser(dbInstance, { username: 'holder', email: 'free@example.com' });
    const me = insertUser(dbInstance, { username: 'me' });
    await patch(holder.id, { email: '' });

    const res = await patch(me.id, { email: 'free@example.com' });

    expect(res.statusCode).toBe(200);
  });

  it('keeps signing in by the email, ignoring case and surrounding spaces, after it was normalized', async () => {
    const me = insertUser(dbInstance, { username: 'me' });
    await patch(me.id, { email: 'Mixed@Example.com' });

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { usernameOrEmail: ' MIXED@example.COM ', password: me.password },
    });

    expect(login.statusCode).toBe(200);
    expect(login.json().user.id).toBe(me.id);
  });
});
