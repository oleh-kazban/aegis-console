import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { apiErrorResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, verifyPassword } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { DEFAULT_TEST_PASSWORD, insertUser } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

const PREFIXES = ['/api/v1/profile', '/api/v1/auth/profile'] as const;
const BUDGET = 5;

describe('change-password rate limit (AC-11)', () => {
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

  const newUser = (username: string) => {
    const user = insertUser(dbInstance, { username });
    return { ...user, token: signSession(app, { sub: user.id }).accessToken };
  };
  const change = (
    prefix: string,
    token: string | undefined,
    currentPassword = 'wrong-current-password',
    newPassword = 'ValidNewPassword1!',
  ) =>
    app.inject({
      method: 'POST',
      url: `${prefix}/change-password`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload: { currentPassword, newPassword, confirmPassword: newPassword },
    });
  const passwordHash = (id: string) =>
    (
      dbInstance.sqlite.prepare('SELECT password_hash FROM users WHERE id = ?').get(id) as {
        password_hash: string;
      }
    ).password_hash;

  it.each(PREFIXES)(
    'answers the sixth call on %s with 429 AUTH_RATE_LIMIT_EXCEEDED',
    async prefix => {
      const user = newUser('limited');
      for (let i = 0; i < BUDGET; i++) {
        expect((await change(prefix, user.token)).statusCode).toBe(400);
      }

      const sixth = await change(prefix, user.token);

      expect(sixth.statusCode).toBe(429);
      const body = sixth.json();
      expect(apiErrorResponseSchema.safeParse(body).success).toBe(true);
      expect(body.errorCode).toBe('AUTH_RATE_LIMIT_EXCEEDED');
    },
  );

  it.each([
    [PREFIXES[0], PREFIXES[1]],
    [PREFIXES[1], PREFIXES[0]],
  ])('shares one budget: five calls on %s make the call on %s the sixth', async (first, second) => {
    const user = newUser('shared');
    for (let i = 0; i < BUDGET; i++) {
      expect((await change(first, user.token)).statusCode).toBe(400);
    }

    expect((await change(second, user.token)).statusCode).toBe(429);
  });

  it('counts calls alternating between both paths against the same five', async () => {
    const user = newUser('mixed');
    const paths = [PREFIXES[0], PREFIXES[1], PREFIXES[0], PREFIXES[1], PREFIXES[0]];
    for (const prefix of paths) {
      expect((await change(prefix, user.token)).statusCode).toBe(400);
    }

    expect((await change(PREFIXES[1], user.token)).statusCode).toBe(429);
    expect((await change(PREFIXES[0], user.token)).statusCode).toBe(429);
  });

  it('does not limit another signed-in user', async () => {
    const first = newUser('first');
    const second = newUser('second');
    for (let i = 0; i < BUDGET; i++) {
      await change(PREFIXES[0], first.token);
    }
    expect((await change(PREFIXES[0], first.token)).statusCode).toBe(429);

    const res = await change(PREFIXES[1], second.token);

    expect(res.statusCode).toBe(400);
  });

  it('keeps a second user at five calls of their own while the first is limited', async () => {
    const first = newUser('first');
    const second = newUser('second');
    for (let i = 0; i < BUDGET; i++) {
      await change(PREFIXES[0], first.token);
    }

    for (let i = 0; i < BUDGET; i++) {
      expect((await change(PREFIXES[0], second.token)).statusCode).toBe(400);
    }
    expect((await change(PREFIXES[0], second.token)).statusCode).toBe(429);
  });

  it('counts calls with a wrong current password, so a correct one after five is refused (P-2)', async () => {
    const user = newUser('guesser');
    for (let i = 0; i < BUDGET; i++) {
      expect((await change(PREFIXES[0], user.token)).statusCode).toBe(400);
    }
    const before = passwordHash(user.id);

    const res = await change(PREFIXES[0], user.token, DEFAULT_TEST_PASSWORD);

    expect(res.statusCode).toBe(429);
    expect(passwordHash(user.id)).toBe(before);
    expect(verifyPassword(DEFAULT_TEST_PASSWORD, passwordHash(user.id))).toBe(true);
  });

  it('counts successful changes too', async () => {
    const user = newUser('changer');
    let current = DEFAULT_TEST_PASSWORD;
    for (let i = 0; i < BUDGET; i++) {
      const next = `BrandNewSecurePassword${i}!`;
      expect((await change(PREFIXES[i % 2], user.token, current, next)).statusCode).toBe(200);
      current = next;
    }

    const res = await change(PREFIXES[0], user.token, current, 'AnotherSecurePassword9!');

    expect(res.statusCode).toBe(429);
    expect(verifyPassword(current, passwordHash(user.id))).toBe(true);
  });

  it('answers 401 without a token and does not consume the budget of any user', async () => {
    const user = newUser('signed');
    for (let i = 0; i < BUDGET + 2; i++) {
      expect((await change(PREFIXES[i % 2], undefined)).statusCode).toBe(401);
    }

    for (let i = 0; i < BUDGET; i++) {
      expect((await change(PREFIXES[0], user.token)).statusCode).toBe(400);
    }
    expect((await change(PREFIXES[0], user.token)).statusCode).toBe(429);
  });

  it('answers 401 for an invalid token on every call, never 429', async () => {
    for (let i = 0; i < BUDGET + 2; i++) {
      const res = await change(PREFIXES[0], 'not-a-token');
      expect(res.statusCode).toBe(401);
      expect(res.json().errorCode).not.toBe('AUTH_RATE_LIMIT_EXCEEDED');
    }
  });

  it('does not limit the other profile routes', async () => {
    const user = newUser('reader');
    for (let i = 0; i < BUDGET + 1; i++) {
      await change(PREFIXES[0], user.token);
    }

    for (const prefix of PREFIXES) {
      const res = await app.inject({
        method: 'GET',
        url: prefix,
        headers: { authorization: `Bearer ${user.token}` },
      });
      expect(res.statusCode).toBe(200);
    }
  });
});
