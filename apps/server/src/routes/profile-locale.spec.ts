import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { apiErrorResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { insertUser } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';

// R-LNG-1 (docs-internal/product/translations.md): the profile reads and saves the interface language.

describe.each(['/api/v1/profile', '/api/v1/auth/profile'])('locale on %s (R-LNG-1)', prefix => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let userId: string;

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
    userId = insertUser(dbInstance, { username: 'me' }).id;
  });

  afterEach(async () => {
    await app.close();
    dbInstance.close();
  });

  const auth = () => ({ authorization: `Bearer ${signSession(app, { sub: userId }).accessToken}` });
  const get = () => app.inject({ method: 'GET', url: prefix, headers: auth() });
  const patch = (payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: prefix, headers: auth(), payload });
  const storedLocale = () =>
    (
      dbInstance.sqlite.prepare('SELECT locale FROM users WHERE id = ?').get(userId) as {
        locale: string | null;
      }
    ).locale;

  it('returns locale null when the operator has not picked a language', async () => {
    const res = await get();

    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('locale', null);
  });

  it('returns the stored locale', async () => {
    dbInstance.sqlite.prepare("UPDATE users SET locale = 'uk-UA' WHERE id = ?").run(userId);

    const res = await get();

    expect(res.json()).toHaveProperty('locale', 'uk-UA');
  });

  it.each(['uk-UA', 'en-US'])('saves %s and returns it', async locale => {
    const res = await patch({ locale });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('locale', locale);
    expect(storedLocale()).toBe(locale);
  });

  it('clears the locale when null is sent', async () => {
    await patch({ locale: 'uk-UA' });

    const res = await patch({ locale: null });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('locale', null);
    expect(storedLocale()).toBeNull();
  });

  it('keeps the stored locale when an older client omits it', async () => {
    await patch({ locale: 'uk-UA' });

    const res = await patch({ timeFormat: '12h' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ locale: 'uk-UA', timeFormat: '12h' });
    expect(storedLocale()).toBe('uk-UA');
  });

  describe('a stored locale the app does not support (CR-3)', () => {
    beforeEach(() => {
      dbInstance.sqlite.prepare("UPDATE users SET locale = 'de-DE' WHERE id = ?").run(userId);
    });

    it('reads it as no language on GET', async () => {
      const res = await get();

      expect(res.statusCode).toBe(200);
      expect(res.json()).toHaveProperty('locale', null);
    });

    it('reads it as no language after saving another field', async () => {
      const res = await patch({ timeFormat: '12h' });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ locale: null, timeFormat: '12h' });
    });
  });

  it.each(['de-DE', 'uk', ''])(
    'rejects %j with 400 VALIDATION_FAILED and a locale field error',
    async locale => {
      const res = await patch({ locale });

      expect(res.statusCode).toBe(400);
      const body = res.json();
      expect(apiErrorResponseSchema.safeParse(body).success).toBe(true);
      expect(body.errorCode).toBe('VALIDATION_FAILED');
      expect(body.fieldErrors?.locale).toBeDefined();
      expect(storedLocale()).toBeNull();
    },
  );
});
