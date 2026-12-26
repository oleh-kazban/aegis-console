import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { apiErrorResponseSchema, healthResponseSchema } from '@aegis/api-contracts';
import { resolveVaultKey } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { loadEnv } from '../config/env';

import { buildApp } from './app';

describe('Fastify App', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'aegis-app-data-'));
  const config = loadEnv({
    PORT: '5000',
    SESSION_SECRET: 'test-session-secret-0123456789-abcdef',
    LOG_LEVEL: 'silent',
    CORS_ORIGIN: 'http://localhost:4200',
    DSM_DATA_DIR: dataDir,
  });

  afterAll(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('GET /api/v1/health returns 200 and valid schema', async () => {
    const app = buildApp({ config });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
    });

    expect(response.statusCode).toBe(200);

    const json = response.json();
    const result = healthResponseSchema.safeParse(json);

    expect(result.success).toBe(true);
    expect(json.status).toBe('ok');
    expect(json.uptime).toBeGreaterThanOrEqual(0);
    expect(new Date(json.timestamp).toString()).not.toBe('Invalid Date');

    await app.close();
    app.closeDb();
  });

  it('sets CORS headers according to config', async () => {
    const app = buildApp({ config });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: {
        origin: 'http://localhost:4200',
      },
    });

    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:4200');

    await app.close();
    app.closeDb();
  });

  it('formats unhandled internal errors into structured INTERNAL_SERVER_ERROR without leaking stack traces', async () => {
    const app = buildApp({ config });
    app.get('/api/v1/boom', async () => {
      throw new Error('Sensitive database connection path C:\\secret\\db.sqlite');
    });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/boom',
    });

    expect(response.statusCode).toBe(500);
    const body = response.json();
    expect(apiErrorResponseSchema.safeParse(body).success).toBe(true);
    expect(body.errorCode).toBe('INTERNAL_SERVER_ERROR');
    expect(body.message).toBe('An unexpected internal server error occurred.');
    expect(JSON.stringify(body)).not.toContain('C:\\secret\\db.sqlite');

    await app.close();
    app.closeDb();
  });

  describe('data directory (DSM_DATA_DIR)', () => {
    let root: string;

    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), 'aegis-app-root-'));
    });

    afterEach(() => {
      vi.restoreAllMocks();
      rmSync(root, { recursive: true, force: true });
    });

    const configFor = (dir: string, extra: Record<string, string> = {}) =>
      loadEnv({ LOG_LEVEL: 'silent', DSM_DATA_DIR: dir, ...extra });

    it('decorates the app with the paths derived from DSM_DATA_DIR', async () => {
      const app = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      try {
        expect(app.dataPaths).toEqual({
          dataDir: root,
          database: path.join(root, 'database', 'manager.sqlite'),
          configBackups: path.join(root, 'backups', 'configs'),
          serverBackups: path.join(root, 'backups', 'servers'),
          logArchives: path.join(root, 'archives', 'logs'),
          steamCmd: path.join(root, 'steamcmd'),
        });
      } finally {
        await app.close();
        app.closeDb();
      }
    });

    it('opens the database file below the data directory', async () => {
      const app = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      await app.close();
      app.closeDb();

      expect(existsSync(path.join(root, 'database', 'manager.sqlite'))).toBe(true);
    });

    it('stores the generated session key in the data directory', async () => {
      const app = buildApp({ config: configFor(root) });
      await app.close();
      app.closeDb();

      expect(readFileSync(path.join(root, '.session.key'), 'utf8').trim()).toMatch(
        /^[0-9a-f]{64}$/,
      );
    });

    it('keeps the vault key in the data directory', async () => {
      vi.stubEnv('STEAM_VAULT_KEY', '');
      vi.stubEnv('DSM_VAULT_KEY', '');
      const app = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      await app.close();
      app.closeDb();

      resolveVaultKey();

      expect(existsSync(path.join(root, '.vault.key'))).toBe(true);
    });

    it('opens the same data from another working directory (R-DATA-5)', async () => {
      const first = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      first.sqlite.pragma('user_version = 4242');
      await first.close();
      first.closeDb();
      const elsewhere = mkdtempSync(path.join(tmpdir(), 'aegis-app-elsewhere-'));
      vi.spyOn(process, 'cwd').mockReturnValue(elsewhere);

      const second = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      try {
        expect(second.sqlite.pragma('user_version', { simple: true })).toBe(4242);
        expect(existsSync(path.join(elsewhere, 'manager-data'))).toBe(false);
      } finally {
        await second.close();
        second.closeDb();
        rmSync(elsewhere, { recursive: true, force: true });
      }
    });

    it('decorates one shared serverDzConfig service', async () => {
      const app = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      try {
        expect(typeof app.serverDzConfig.sync).toBe('function');
        expect(typeof app.serverDzConfig.recordExternalChange).toBe('function');
      } finally {
        await app.close();
        app.closeDb();
      }
    });
  });

  describe('non-loopback listen warning', () => {
    const WARN_LEVEL = 40;

    async function listenAndCollectLogs(host: string) {
      const lines: string[] = [];
      const app = buildApp({
        config: { ...config, HOST: host, LOG_LEVEL: 'warn' },
        logStream: { write: line => lines.push(line) },
      });
      try {
        await app.listen({ port: 0, host: '127.0.0.1' });
      } finally {
        await app.close();
        app.closeDb();
      }
      return lines.map(line => JSON.parse(line) as { level: number; msg: string });
    }

    it('logs one warn-level line mentioning HTTPS when HOST is 0.0.0.0', async () => {
      const logs = await listenAndCollectLogs('0.0.0.0');

      const warnings = logs.filter(l => l.level === WARN_LEVEL && /HTTPS/.test(l.msg));
      expect(warnings).toHaveLength(1);
    });

    it('logs no HTTPS warning when HOST is 127.0.0.1', async () => {
      const logs = await listenAndCollectLogs('127.0.0.1');

      expect(logs.filter(l => /HTTPS/.test(l.msg))).toHaveLength(0);
    });
  });

  it('rejects an SSE ticket issued with role setup (role gate)', async () => {
    const app = buildApp({ config });
    app.get('/api/v1/__sse-probe', { onRequest: [app.authenticateSse] }, async () => ({ ok: 1 }));
    try {
      await app.ready();
      const { sid, userId } = signSession(app, { role: 'setup' });
      const { ticket } = app.sseTickets.issue({ sub: userId, role: 'setup', sid });

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/__sse-probe?ticket=${encodeURIComponent(ticket)}`,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    } finally {
      await app.close();
      app.closeDb();
    }
  });
});

describe('request body errors (PBI-2)', () => {
  it.each([
    [413, 'application/json', JSON.stringify({ text: 'x'.repeat(2_000_000) })],
    [415, 'application/xml', '<a/>'],
  ])('answers %i with the standard error body', async (status, contentType, payload) => {
    const app = buildApp({ config: loadEnv({ NODE_ENV: 'test' }) });
    app.post('/api/v1/echo', async () => ({}));

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/echo',
      headers: { 'content-type': contentType },
      payload,
    });

    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ errorCode: 'VALIDATION_FAILED' });

    await app.close();
    app.closeDb();
  });
});
