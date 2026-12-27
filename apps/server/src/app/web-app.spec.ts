import type { FastifyInstance } from 'fastify';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { loadEnv } from '../config/env';

import { buildApp } from './app';
import { isAppRoute } from './web-app';

// CRLF, as a build on a Windows checkout may write it.
const INDEX =
  '<!doctype html><title>fake app</title><script>\r\ndocument.title = "a";\r\nrun();\r\n</script>';
// sha256 of the script text with LF endings, which is what the browser hashes (openssl).
const SCRIPT_HASH = "'sha256-4RLLTMuSAzSkkWmXRVgr80vVnfVF/GZuZnti3bCG0W0='";
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${SCRIPT_HASH}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
const CANARY = 'CANARY-outside-the-web-folder';
const HIDDEN = 'HIDDEN-dot-file-content';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const NOT_FOUND = { statusCode: 404, error: 'Not Found', message: 'Route not found' };
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

/** path in the web folder, content, expected content type */
const FILES: [string, string, RegExp][] = [
  ['index.html', INDEX, /^text\/html/],
  ['favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>', /^image\/svg\+xml/],
  ['assets/app-abc.js', 'console.log("app");', /^(application|text)\/javascript/],
  ['assets/app-abc.css', 'body { margin: 0 }', /^text\/css/],
  ['assets/content/faq.md', '# FAQ', /^text\/markdown/],
  ['assets/images/logo.png', 'not-really-a-png', /^image\/png/],
];

let root: string;
let webDir: string;
let app: FastifyInstance;
let dbi: DatabaseInstance;
let port: number;
const logLines: string[] = [];

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'aegis-web-app-'));
  webDir = path.join(root, 'web');
  for (const [name, content] of FILES) write(path.join(webDir, name), content);
  write(path.join(webDir, '.secret'), HIDDEN);
  write(path.join(webDir, '.d', 'x'), HIDDEN);
  write(path.join(webDir, 'assets', '.env'), HIDDEN);
  write(path.join(root, 'canary.txt'), CANARY);

  dbi = initDatabase({ dbPath: ':memory:' });
  app = buildApp({
    config: loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'info',
      DSM_WEB_DIR: webDir,
      DSM_DATA_DIR: path.join(root, 'data'),
    }),
    db: dbi,
    logStream: { write: line => logLines.push(line) },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  port = typeof address === 'object' && address ? address.port : 0;
});

afterAll(async () => {
  await app.close();
  dbi.close();
  rmSync(root, { recursive: true, force: true });
});

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers });

/** Sends the path exactly as written: `inject` and `fetch` normalise `..`. */
function rawGet(rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: rawPath }, res => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }),
      );
    })
      .on('error', reject)
      .end();
  });
}

describe('the app page (AC-1, AC-2)', () => {
  it.each([
    '/',
    '/index.html',
    '/login',
    '/login?next=%2Fplayers',
    '/servers/42/players/abc-def',
    '/players/john.doe',
    '/missing.png',
    '/apiary',
    '/assets-help',
  ])('answers %s without a token with index.html and no-cache', async url => {
    const res = await get(url);

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe(INDEX);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('answers HEAD on a client route without a body', async () => {
    const res = await app.inject({ method: 'HEAD', url: '/login' });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toBe('');
  });
});

describe('files of the web folder (AC-3, AC-4)', () => {
  it.each(FILES)('serves %s with its bytes and content type', async (name, content, type) => {
    const res = await get(`/${name}`);

    expect(res.statusCode).toBe(200);
    expect(res.rawPayload).toEqual(Buffer.from(content));
    expect(res.headers['content-type']).toMatch(type);
  });

  it.each(FILES)('answers HEAD for %s like GET, without a body', async name => {
    const viaGet = await get(`/${name}`);
    const res = await app.inject({ method: 'HEAD', url: `/${name}` });

    expect(res.statusCode).toBe(viaGet.statusCode);
    for (const header of ['content-type', 'content-length', 'cache-control', 'etag']) {
      expect(res.headers[header]).toBe(viaGet.headers[header]);
    }
    expect(res.body).toBe('');
  });

  it.each(['/assets/app-abc.js', '/assets/app-abc.css'])(
    'lets the hashed file %s be cached for a year',
    async url => {
      expect((await get(url)).headers['cache-control']).toBe(IMMUTABLE);
    },
  );

  const revalidated = [
    '/',
    '/index.html',
    '/favicon.svg',
    '/assets/content/faq.md',
    '/assets/images/logo.png',
  ];

  it.each(revalidated)('makes the browser revalidate %s', async url => {
    expect((await get(url)).headers['cache-control']).toBe('no-cache');
  });

  it.each(revalidated)('answers 304 for an unchanged %s by If-None-Match', async url => {
    const etag = String((await get(url)).headers.etag);

    const res = await get(url, { 'if-none-match': etag });

    expect(res.statusCode).toBe(304);
    expect(res.body).toBe('');
  });

  it.each(revalidated)('answers 304 for an unchanged %s by If-Modified-Since', async url => {
    const modified = String((await get(url)).headers['last-modified']);

    const res = await get(url, { 'if-modified-since': modified });

    expect(res.statusCode).toBe(304);
  });

  it('sends the new content when the file changed since the validator', async () => {
    const faq = path.join(webDir, 'assets', 'content', 'faq.md');
    const etag = String((await get('/assets/content/faq.md')).headers.etag);
    writeFileSync(faq, '# FAQ, second edition');

    const res = await get('/assets/content/faq.md', { 'if-none-match': etag });
    writeFileSync(faq, '# FAQ');

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('# FAQ, second edition');
  });

  it('ignores a Range header and sends the whole file', async () => {
    const res = await get('/assets/app-abc.js', { range: 'bytes=999999-' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('console.log("app");');
  });

  it('answers a failing If-Match with 412, not a server error', async () => {
    const res = await get('/favicon.svg', { 'if-match': '"something-else"' });

    expect(res.statusCode).toBe(412);
    expect(res.body).toBe('');
  });
});

describe('missing assets and folders (AC-5)', () => {
  it.each([
    '/assets/app-old.js',
    '/assets/content/faq.de.md',
    '/assets/',
    '/assets/content/',
    '/ASSETS/app-old.js',
  ])('answers %s with the JSON 404', async url => {
    const res = await get(url);

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual(NOT_FOUND);
    expect(res.headers['cache-control'] ?? '').not.toContain('max-age');
  });
});

describe('API paths (AC-6, AC-7)', () => {
  it.each(['/api', '/api/', '/api/v1/nope', '/%61pi/nope', '//api/nope', '/API/v1/nope'])(
    'answers GET %s with the JSON 404',
    async url => {
      const res = await rawGet(url);

      expect(res.status).toBe(404);
      expect(JSON.parse(res.body)).toEqual(NOT_FOUND);
    },
  );

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'answers %s on unknown API and non-API paths with the JSON 404',
    async method => {
      for (const url of [
        '/api/v1/nope',
        '/api',
        '/',
        '/login',
        '/index.html',
        '/assets/app-abc.js',
      ]) {
        const res = await app.inject({ method, url });

        expect(res.statusCode, url).toBe(404);
        expect(res.json(), url).toEqual(NOT_FOUND);
      }
    },
  );

  it('keeps the answer of a known API route without a token', async () => {
    const res = await get('/api/v1/auth/sessions');

    expect(res.statusCode).toBe(401);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('keeps the answer of a known API route with a token', async () => {
    const signed = signSession(app);

    const res = await get('/api/v1/auth/sessions', {
      authorization: `Bearer ${signed.accessToken}`,
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('keeps the event stream', async () => {
    const signed = signSession(app);
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/realtime/sse`, {
      headers: { authorization: `Bearer ${signed.accessToken}` },
    });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    try {
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  });
});

describe('traversal and hidden files (AC-8, AC-9)', () => {
  const traversal = (): string[] => {
    const canary = path.join(root, 'canary.txt').replaceAll('\\', '/');
    return [
      '/../canary.txt',
      '/assets/../../canary.txt',
      '/%2e%2e/canary.txt',
      '/%2e%2e%2fcanary.txt',
      '/..%2fcanary.txt',
      '/assets/..%2f..%2fcanary.txt',
      '/..%5ccanary.txt',
      '/..\\canary.txt',
      '/assets\\..\\..\\canary.txt',
      '/%252e%252e%252fcanary.txt',
      `/${canary}`,
      `//${canary}`,
      `/${encodeURIComponent(canary)}`,
      '/%00',
      '/index.html%00',
      '/..%00/canary.txt',
      '/%zz',
      '/%',
      '/%c0%ae%c0%ae/canary.txt',
    ];
  };

  it('never returns a file outside the web folder, never fails with a 500, and keeps serving', async () => {
    for (const url of traversal()) {
      const res = await rawGet(url);

      expect(res.body, url).not.toContain(CANARY);
      expect(res.status, url).toBeLessThan(500);
    }
    expect((await rawGet('/')).body).toBe(INDEX);
  });

  it.each(['/.secret', '/%2esecret', '/.d/x', '/%2ed/x', '/.d%2fx', '/assets/.env'])(
    'does not return the content of %s',
    async url => {
      const res = await rawGet(url);

      expect(res.body).not.toContain(HIDDEN);
      expect(res.status).toBeLessThan(500);
    },
  );
});

describe('headers and logs (NFR-1, NFR-2)', () => {
  it.each(['/', '/login', '/assets/app-abc.js', '/assets/app-old.js', '/api/v1/nope'])(
    'sends the security headers on %s',
    async url => {
      expect((await get(url)).headers).toMatchObject(SECURITY_HEADERS);
    },
  );

  it('keeps query credentials out of the log and the URL out of the 404 body', async () => {
    await get('/login?sessionToken=SECRET-PAGE');
    await get('/assets/app-abc.js?ticket=SECRET-FILE');
    const missing = await get('/assets/app-old.js?ticket=SECRET-MISSING');

    const log = logLines.join('\n');
    expect(log).toContain('/assets/app-abc.js');
    expect(log).not.toContain('SECRET-');
    expect(missing.body).not.toContain('app-old');
    expect(missing.body).not.toContain('SECRET-');
  });
});

describe('Content-Security-Policy of the served app (AC-1, AC-3, AC-7)', () => {
  const expectPolicy = (headers: Record<string, unknown>, label: string) => {
    expect(headers, label).toMatchObject({ ...SECURITY_HEADERS, 'content-security-policy': CSP });
    expect(headers, label).not.toHaveProperty('strict-transport-security');
  };

  it.each([
    ['/', 200],
    ['/login', 200],
    ['/assets/app-abc.js', 200],
    ['/assets/app-old.js', 404],
    ['/api/v1/nope', 404],
    ['/api/v1/auth/sessions', 401],
    ['/health', 200],
  ])('sends the policy with the script hash on %s (%i)', async (url, status) => {
    const res = await get(url);

    expect(res.statusCode).toBe(status);
    expectPolicy(res.headers, url);
  });

  it('sends it on an API success', async () => {
    const signed = signSession(app);

    const res = await get('/api/v1/auth/sessions', {
      authorization: `Bearer ${signed.accessToken}`,
    });

    expect(res.statusCode).toBe(200);
    expectPolicy(res.headers, 'API success');
  });

  it('sends it on a CORS preflight', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/auth/login',
      headers: { origin: 'http://localhost:4200', 'access-control-request-method': 'POST' },
    });

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    expectPolicy(res.headers, 'preflight');
  });

  it('sends it on a 429', async () => {
    const login = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { usernameOrEmail: 'nobody', password: 'wrong' },
      });
    for (let i = 0; i < 10; i++) await login();

    const res = await login();

    expect(res.statusCode).toBe(429);
    expectPolicy(res.headers, '429');
  });

  it('sends it on the event stream', async () => {
    const signed = signSession(app);
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/realtime/sse`, {
      headers: { authorization: `Bearer ${signed.accessToken}` },
    });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    try {
      expect(res.status).toBe(200);
      expectPolicy(Object.fromEntries(res.headers), 'stream');
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  });
});

describe('web serving off (AC-12)', () => {
  it.each(['development', 'test'])('answers / and /login with the JSON 404 in %s', async env => {
    const offDb = initDatabase({ dbPath: ':memory:' });
    const off = buildApp({
      config: loadEnv({
        NODE_ENV: env,
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_WEB_DIR: '',
        DSM_DATA_DIR: path.join(root, 'data-off'),
      }),
      db: offDb,
    });
    try {
      for (const url of ['/', '/login', '/index.html']) {
        const res = await off.inject({ method: 'GET', url });

        expect(res.statusCode, url).toBe(404);
        expect(res.json(), url).toEqual(NOT_FOUND);
      }
    } finally {
      await off.close();
      offDb.close();
    }
  });
});

describe('isAppRoute', () => {
  it.each([
    ['GET', '/'],
    ['HEAD', '/login'],
    ['GET', '/login?next=/api/v1'],
    ['GET', '/apiary'],
    ['GET', '/assets'],
    ['GET', '/settings/api'],
  ])('treats %s %s as a page', (method, url) => {
    expect(isAppRoute(method, url)).toBe(true);
  });

  it.each([
    ['POST', '/login'],
    ['OPTIONS', '/login'],
    ['GET', '/api'],
    ['GET', '/api?x=1'],
    ['GET', '/Api/v1/nope'],
    ['GET', '/%61pi/nope'],
    ['GET', '//api/nope'],
    ['GET', '/x/../api/nope'],
    ['GET', '\\api\\nope'],
    ['GET', '/assets/'],
    ['GET', '/assets/gone.js'],
    ['GET', '/assets%2fgone.js'],
    ['GET', '/%zz'],
  ])('does not treat %s %s as a page', (method, url) => {
    expect(isAppRoute(method, url)).toBe(false);
  });
});
