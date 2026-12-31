import fs, {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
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
          databaseBackups: path.join(root, 'backups', 'database'),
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

    /** A database behind this build, with no real or fake migration added. */
    const leaveAuditLogPending = async () => {
      const app = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      // Every migration from the audit log on is idempotent, so they all run again.
      app.sqlite.prepare("DELETE FROM _dsm_migrations WHERE id >= '0030'").run();
      await app.close();
      app.closeDb();
    };

    const startWithLogs = async () => {
      const lines: string[] = [];
      const app = buildApp({
        config: configFor(root, { SESSION_SECRET: 'x'.repeat(40), LOG_LEVEL: 'info' }),
        logStream: { write: line => lines.push(line) },
      });
      await app.close();
      app.closeDb();
      return lines.map(line => JSON.parse(line) as { level: number; msg: string });
    };

    const copyDir = () => path.join(root, 'backups', 'database');

    it('copies the database before an upgrade and prints the path at any LOG_LEVEL', async () => {
      await leaveAuditLogPending();
      const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

      const app = buildApp({
        config: configFor(root, { SESSION_SECRET: 'x'.repeat(40), LOG_LEVEL: 'fatal' }),
      });
      await app.close();
      app.closeDb();

      const copy = path.join(copyDir(), 'before-0029_user_disabled.sqlite');
      const printed = stdout.mock.calls
        .map(([chunk]) => String(chunk))
        .filter(chunk => chunk.includes('Database copied'));
      expect(printed).toEqual([`Database copied before the upgrade: ${copy}\n`]);
      expect(existsSync(copy)).toBe(true);
    });

    it('logs a warning that names an old copy it cannot remove', async () => {
      await leaveAuditLogPending();
      mkdirSync(copyDir(), { recursive: true });
      const names = [1, 2, 3, 4, 5].map(n => `before-000${n}_old.sqlite`);
      names.forEach((name, i) => {
        const file = path.join(copyDir(), name);
        writeFileSync(file, '');
        utimesSync(file, i + 1, i + 1);
      });
      vi.spyOn(fs, 'unlinkSync').mockImplementation(() => {
        throw new Error('EBUSY: resource busy');
      });

      const logs = await startWithLogs();

      expect(logs).toContainEqual(
        expect.objectContaining({
          level: 40,
          msg: expect.stringContaining(path.join(copyDir(), names[0])),
        }),
      );
    });

    it('refuses to build on a database from a newer Aegis', async () => {
      const app = buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) });
      app.sqlite
        .prepare("INSERT INTO _dsm_migrations (id, name, applied_at) VALUES ('9999_new', 'new', 1)")
        .run();
      await app.close();
      app.closeDb();

      expect(() =>
        buildApp({ config: configFor(root, { SESSION_SECRET: 'x'.repeat(40) }) }),
      ).toThrow(`No usable copy was found in ${copyDir()}.`);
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
    const dataDir = mkdtempSync(path.join(tmpdir(), 'aegis-app-body-'));
    onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
    const app = buildApp({ config: loadEnv({ NODE_ENV: 'test', DSM_DATA_DIR: dataDir }) });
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
