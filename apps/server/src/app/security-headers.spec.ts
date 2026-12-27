import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { loadEnv } from '../config/env';

import { buildApp } from './app';
import { contentSecurityPolicy } from './security-headers';

/** The whole policy (AC-2), with the given extra `script-src` sources. */
const policy = (...hashes: string[]) =>
  [
    "default-src 'self'",
    ["script-src 'self'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

// sha256 of the text `\ndocument.title = "a";\nrun();\n`, computed with openssl.
const SCRIPT_HASH = "'sha256-4RLLTMuSAzSkkWmXRVgr80vVnfVF/GZuZnti3bCG0W0='";
const SCRIPT = '<script>\ndocument.title = "a";\nrun();\n</script>';

const EXPECTED = {
  'content-security-policy': policy(),
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

const expectHeaders = (headers: Record<string, unknown>) => {
  expect(headers).toMatchObject(EXPECTED);
};

describe('contentSecurityPolicy (AC-2, AC-7)', () => {
  it('limits every source to the own origin when the page has no inline script', () => {
    expect(contentSecurityPolicy()).toBe(policy());
    expect(contentSecurityPolicy('<!doctype html><title>x</title>')).toBe(policy());
  });

  it('allows the exact inline script of the page by its hash', () => {
    expect(contentSecurityPolicy(`<head>${SCRIPT}</head>`)).toBe(policy(SCRIPT_HASH));
  });

  it.each(['\r\n', '\r'])('gives the same hash for a page with %j line endings', ending => {
    expect(contentSecurityPolicy(SCRIPT.replaceAll('\n', ending))).toBe(policy(SCRIPT_HASH));
  });

  it('follows a changed inline script', () => {
    const changed = contentSecurityPolicy(SCRIPT.replace('run();', 'walk();'));

    expect(changed).toContain("'sha256-");
    expect(changed).not.toContain(SCRIPT_HASH);
  });

  it('finds the script whatever the case of its tags, as HTML does', () => {
    expect(contentSecurityPolicy('<SCRIPT>\ndocument.title = "a";\nrun();\n</Script >')).toBe(
      policy(SCRIPT_HASH),
    );
  });

  it('hashes the script text as UTF-8', () => {
    expect(contentSecurityPolicy('<script>say("Привіт")</script>')).toBe(
      policy("'sha256-8pYrQexA977U5NVnMK7pCB/ndx+RjHIU5noZ/kY5E0c='"),
    );
  });

  it('allows each of several inline scripts, and no script loaded by src', () => {
    const result = contentSecurityPolicy(
      `${SCRIPT}<script type="module" src="/assets/app.js"></script><script>say("Привіт")</script>`,
    );

    expect(result).toBe(
      policy(SCRIPT_HASH, "'sha256-8pYrQexA977U5NVnMK7pCB/ndx+RjHIU5noZ/kY5E0c='"),
    );
  });

  it.each(['unsafe-eval', 'upgrade-insecure-requests', '*', 'http:', 'https:'])(
    'never contains %s',
    forbidden => {
      expect(contentSecurityPolicy(SCRIPT)).not.toContain(forbidden);
    },
  );
});

describe('Security headers on every API response (AC-1)', () => {
  let app: FastifyInstance;
  let dbi: DatabaseInstance;
  let baseUrl: string;

  beforeAll(async () => {
    dbi = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbi,
    });
    baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
  });

  afterAll(async () => {
    await app.close();
    dbi.close();
  });

  it('sets them on /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBeLessThan(600);
    expectHeaders(res.headers);
  });

  it('sets them on an authenticated success response', async () => {
    const signed = signSession(app);
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { authorization: `Bearer ${signed.accessToken}` },
    });
    expect(res.statusCode).toBe(200);
    expectHeaders(res.headers);
  });

  it('sets them on a 401 error body', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/sessions' });
    expect(res.statusCode).toBe(401);
    expectHeaders(res.headers);
  });

  it('sets them on a 400 validation error', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {} });
    expect(res.statusCode).toBe(400);
    expectHeaders(res.headers);
  });

  it('sets them on a 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(res.statusCode).toBe(404);
    expectHeaders(res.headers);
  });

  it('sets them on a 429 rate-limit response', async () => {
    const responses = [];
    for (let i = 0; i < 11; i++) {
      responses.push(
        await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { usernameOrEmail: 'nobody', password: 'wrong' },
        }),
      );
    }
    const last = responses[10];
    expect(last.statusCode).toBe(429);
    expectHeaders(last.headers);
  });

  it('sets them on a CORS preflight response', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/auth/login',
      headers: {
        origin: 'http://localhost:4200',
        'access-control-request-method': 'POST',
      },
    });
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    expectHeaders(res.headers);
  });

  it('sets them on a real event stream response', async () => {
    const signed = signSession(app);
    const res = await fetch(`${baseUrl}/api/v1/realtime/sse`, {
      headers: { authorization: `Bearer ${signed.accessToken}` },
    });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    try {
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      expect(Object.fromEntries(res.headers)).toMatchObject(EXPECTED);
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  });
});

describe('Unknown route with secrets in the query (AC-1, AC-3)', () => {
  it('answers a 404 without the URL, with the headers, and logs neither secret', async () => {
    const lines: string[] = [];
    const dbi = initDatabase({ dbPath: ':memory:' });
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'info',
      }),
      db: dbi,
      logStream: { write: line => lines.push(line) },
    });
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/nope?ticket=SECRET-1&sessionToken=SECRET-2',
      });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({
        statusCode: 404,
        error: 'Not Found',
        message: 'Route not found',
      });
      expectHeaders(res.headers);
      const log = lines.join('\n');
      expect(log).not.toContain('SECRET-1');
      expect(log).not.toContain('SECRET-2');
    } finally {
      await app.close();
      dbi.close();
    }
  });
});

describe('Request log redaction in the app (AC-3)', () => {
  it('does not leave a sessionToken query value in the log output', async () => {
    const lines: string[] = [];
    const dbi = initDatabase({ dbPath: ':memory:' });
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'info',
      }),
      db: dbi,
      logStream: { write: line => lines.push(line) },
    });
    try {
      await app.inject({ method: 'GET', url: '/health?sessionToken=SECRET-VALUE-123&x=1' });
      await app.inject({ method: 'GET', url: '/health?session%54oken=SECRET-ENCODED-456' });
      const log = lines.join('\n');
      expect(log).toContain('sessionToken=[REDACTED]');
      expect(log).not.toContain('SECRET-VALUE-123');
      expect(log).not.toContain('SECRET-ENCODED-456');
    } finally {
      await app.close();
      dbi.close();
    }
  });
});
