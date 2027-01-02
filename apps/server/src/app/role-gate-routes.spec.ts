import type { FastifyInstance, RouteOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { USER_ROLE_VALUES } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { insertUser } from '../__fixtures__/users';
import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

import { createFakeModule } from './__fixtures__/fake-module';
import { buildApp } from './app';
import {
  ADMIN_FORBIDDEN_MESSAGE,
  requireAdmin,
  requireRoot,
  ROLE_GATE_OPEN_ROUTES,
  TEMPORARY_PASSWORD_OPEN_ROUTES,
} from './role-guards';

const PUBLIC_ROUTES = [
  'GET /api/v1/health',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/refresh',
];
const ADMIN_GUARDED_ROUTES = [
  'DELETE /api/v1/servers/:id',
  'DELETE /api/v1/servers/:id/bans/:target',
  'DELETE /api/v1/servers/:id/mods/:modId',
  'DELETE /api/v1/servers/:id/restart-schedules/:scheduleId',
  'DELETE /api/v1/servers/:id/whitelist/:playerId',
  'GET /api/v1/servers/:id/backups/:backupId/download',
  'GET /api/v1/servers/:id/config/server-dz',
  'GET /api/v1/servers/:id/config/server-dz/revisions',
  'GET /api/v1/servers/:id/config/server-dz/revisions/:revisionId',
  'GET /api/v1/servers/:id/launch-command',
  'GET /api/v1/servers/:id/players',
  'GET /api/v1/servers/:id/query',
  'GET /api/v1/servers/:id/telemetry',
  'GET /api/v1/settings/steam',
  'GET /api/v1/workshop/search',
  'PATCH /api/v1/servers/:id',
  'PATCH /api/v1/servers/:id/mods/:modId',
  'PATCH /api/v1/servers/:id/restart-schedules/:scheduleId',
  'PATCH /api/v1/settings/steam',
  'POST /api/v1/servers',
  'POST /api/v1/servers/:id/bans',
  'POST /api/v1/servers/:id/config/battleye/sync',
  'POST /api/v1/servers/:id/config/server-dz/bootstrap',
  'POST /api/v1/servers/:id/config/server-dz/lock',
  'POST /api/v1/servers/:id/config/server-dz/lock/heartbeat',
  'POST /api/v1/servers/:id/config/server-dz/lock/release',
  'POST /api/v1/servers/:id/config/server-dz/revisions/:revisionId/restore',
  'POST /api/v1/servers/:id/config/server-dz/sync',
  'POST /api/v1/servers/:id/config/server-dz/validate',
  'POST /api/v1/servers/:id/force-stop',
  'POST /api/v1/servers/:id/mods',
  'POST /api/v1/servers/:id/mods/:modId/download',
  'POST /api/v1/servers/:id/mods/batch',
  'POST /api/v1/servers/:id/mods/check-updates',
  'POST /api/v1/servers/:id/mods/download-batch',
  'POST /api/v1/servers/:id/mods/import',
  'POST /api/v1/servers/:id/mods/replace-real-folders',
  'POST /api/v1/servers/:id/mods/verify',
  'POST /api/v1/servers/:id/broadcast',
  'POST /api/v1/servers/:id/players/:slot/ban',
  'POST /api/v1/servers/:id/players/:slot/kick',
  'POST /api/v1/servers/:id/restart',
  'POST /api/v1/servers/:id/restart-schedules',
  'POST /api/v1/servers/:id/backups',
  'POST /api/v1/servers/:id/backups/delete',
  'POST /api/v1/servers/:id/backups/:backupId/restore',
  'POST /api/v1/servers/:id/backups/:backupId/download-ticket',
  'PUT /api/v1/servers/:id/backups/retention',
  'POST /api/v1/servers/:id/wipe',
  'POST /api/v1/servers/:id/start',
  'POST /api/v1/servers/:id/stop',
  'POST /api/v1/servers/:id/stop/cancel',
  'POST /api/v1/servers/:id/update',
  'POST /api/v1/servers/:id/validate-paths',
  'POST /api/v1/servers/disk-query-port',
  'POST /api/v1/servers/:id/whitelist',
  'POST /api/v1/settings/steam/challenge/abort',
  'POST /api/v1/settings/steam/challenge/respond',
  'POST /api/v1/settings/steam/detect',
  'POST /api/v1/settings/steam/diagnostics',
  'POST /api/v1/settings/steam/install',
  'POST /api/v1/settings/steam/session/clear',
  'POST /api/v1/settings/steam/session/login',
  'POST /api/v1/tasks/:taskId/cancel',
  'POST /api/v1/workshop/lookup',
  'PUT /api/v1/servers/:id/config/server-dz',
  'PUT /api/v1/servers/:id/mods/reorder',
];
const ROOT_GUARDED_ROUTES = [
  'DELETE /api/v1/operators/:id',
  'DELETE /api/v1/operators/:id/sessions/:sessionId',
  'GET /api/v1/audit',
  'GET /api/v1/audit/filters',
  'GET /api/v1/operators/:id/sessions',
  'GET /api/v1/operators',
  'PATCH /api/v1/operators/:id',
  'POST /api/v1/operators',
  'POST /api/v1/operators/:id/reset-password',
  'POST /api/v1/operators/:id/revoke-sessions',
];
const TEMPORARY_PASSWORD_ROUTES = [
  'GET /api/v1/auth/me',
  'POST /api/v1/auth/logout',
  'POST /api/v1/auth/profile/change-password',
  'POST /api/v1/profile/change-password',
];
const ADMIN_GUARDED_ROUTE_COUNT = ADMIN_GUARDED_ROUTES.length;
const DUMMY_PARAM = '00000000-0000-4000-8000-000000000000';
// A fake module, so the gate is proven whatever the build list holds.
const MODULES = [createFakeModule().entry];
// Module routes get their auth hook from the wrapper scope, which `route.onRequest` does not list.
const isModuleRoute = (url: string) =>
  MODULES.some(
    m =>
      url.startsWith(`/api/v1/servers/:id/modules/${m.manifest.id}/`) ||
      url.startsWith(`/api/v1/modules/${m.manifest.id}/`),
  );

interface RouteEntry {
  key: string;
  method: string;
  url: string;
  hooks: unknown[];
  schema: unknown;
}

function toArray<T>(value: T | readonly T[] | undefined): T[] {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? [...value] : [value as T];
}

describe('role gate over every registered route', () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let processManager: FakeProcessManager;
  let routes: RouteEntry[];

  beforeAll(async () => {
    db = initDatabase({ dbPath: ':memory:' });
    processManager = new FakeProcessManager();
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db,
      processManager,
      modules: MODULES,
    });
    const table: RouteEntry[] = [];
    // Plugins load at ready(), so a root hook added now sees every route.
    app.addHook('onRoute', (route: RouteOptions) => {
      for (const method of toArray(route.method)) {
        table.push({
          key: `${method} ${route.url}`,
          method,
          url: route.url,
          hooks: toArray(route.onRequest as unknown),
          schema: route.schema,
        });
      }
    });
    await app.ready();
    routes = table.filter(r => r.method !== 'HEAD' && r.method !== 'OPTIONS');
  });

  afterAll(async () => {
    await app.close();
    db.close();
  });

  const isPublic = (r: RouteEntry) => PUBLIC_ROUTES.includes(r.key);
  const isOpen = (r: RouteEntry) => ROLE_GATE_OPEN_ROUTES.has(r.key);
  const hasAuthHook = (r: RouteEntry) =>
    r.hooks.includes(app.authenticate) ||
    r.hooks.includes(app.authenticateSse) ||
    r.hooks.includes(app.authenticateDownload) ||
    r.hooks.includes(app.authenticateIgnoringSession);
  const isAdminGuarded = (r: RouteEntry) => r.hooks.includes(requireAdmin);
  const concreteUrl = (r: RouteEntry) => r.url.replace(/:\w+/g, DUMMY_PARAM);
  const callAs = (r: RouteEntry, role?: string) =>
    app.inject({
      method: r.method as 'GET',
      url: concreteUrl(r),
      headers: {
        authorization: `Bearer ${signSession(app, { sub: 'probe', tokenRole: role ?? null }).accessToken}`,
      },
    });

  it('registers the routes of the application', () => {
    expect(routes.length).toBeGreaterThan(ADMIN_GUARDED_ROUTE_COUNT);
  });

  it('leaves only the pinned public routes without an auth hook (AC-5)', () => {
    const unauthenticated = routes
      .filter(r => !hasAuthHook(r) && !isModuleRoute(r.url))
      .map(r => r.key);
    expect(unauthenticated.sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('answers 401 without a token on every module route', async () => {
    const targets = routes.filter(r => isModuleRoute(r.url));
    expect(targets.length).toBeGreaterThan(0);

    for (const route of targets) {
      const res = await app.inject({ method: route.method as 'GET', url: concreteUrl(route) });
      expect(res.statusCode, route.key).toBe(401);
    }
  });

  it('gates the appliance routes of a module behind the default role gate', async () => {
    const targets = routes.filter(r => r.url.startsWith('/api/v1/modules/'));
    expect(targets.length).toBeGreaterThan(0);

    for (const route of targets) {
      const res = await callAs(route, 'viewer');
      expect(res.statusCode, route.key).toBe(403);
      expect(res.json().errorCode, route.key).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    }
  });

  it('lists only registered routes in the allowlist (AC-8)', () => {
    const keys = routes.map(r => r.key);
    for (const open of ROLE_GATE_OPEN_ROUTES) {
      expect(keys).toContain(open);
    }
  });

  it('registers POST /api/v1/setup/root behind authenticate, on the allowlist and not public (AC-14)', () => {
    const key = 'POST /api/v1/setup/root';
    const route = routes.find(r => r.key === key);

    expect(route).toBeDefined();
    expect(ROLE_GATE_OPEN_ROUTES.has(key)).toBe(true);
    expect(PUBLIC_ROUTES).not.toContain(key);
    expect(route && hasAuthHook(route)).toBe(true);
    expect(route && isAdminGuarded(route)).toBe(false);
  });

  it('registers POST /api/v1/auth/logout behind the ignore-session hook, on the allowlist and not public (AC-2)', () => {
    const key = 'POST /api/v1/auth/logout';
    const route = routes.find(r => r.key === key);

    expect(route).toBeDefined();
    expect(ROLE_GATE_OPEN_ROUTES.has(key)).toBe(true);
    expect(PUBLIC_ROUTES).not.toContain(key);
    expect(route?.hooks).toContain(app.authenticateIgnoringSession);
    expect(route && isAdminGuarded(route)).toBe(false);
  });

  it('lets a setup token sign out (AC-2)', async () => {
    const { accessToken } = signSession(app, { role: 'setup' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { authorization: `Bearer ${accessToken}` },
    });

    expect(res.statusCode).toBe(204);
  });

  it('carries requireAdmin on exactly the pinned admin-guarded routes (AC-9)', () => {
    const guarded = routes.filter(isAdminGuarded).map(r => r.key);
    expect(guarded.sort()).toEqual([...ADMIN_GUARDED_ROUTES].sort());
  });

  it('uses the shared requireAdmin on every pinned route, after an auth hook (AC-9)', () => {
    const guarded = routes.filter(isAdminGuarded);
    expect(guarded).toHaveLength(ADMIN_GUARDED_ROUTE_COUNT);
    // A module route has its auth hook on the wrapper scope; the 401 test above covers it.
    for (const route of guarded.filter(r => !isModuleRoute(r.url))) {
      expect(hasAuthHook(route), route.key).toBe(true);
      const authIndex = route.hooks.findIndex(
        h => h === app.authenticate || h === app.authenticateSse || h === app.authenticateDownload,
      );
      expect(authIndex, route.key).toBeLessThan(route.hooks.indexOf(requireAdmin));
    }
  });

  it('denies a setup token on every route outside the public list and the allowlist (AC-5)', async () => {
    const targets = routes.filter(r => !isPublic(r) && !isOpen(r));
    expect(targets.length).toBeGreaterThan(ADMIN_GUARDED_ROUTE_COUNT);

    for (const route of targets) {
      const res = await callAs(route, 'setup');
      expect(res.statusCode, route.key).toBe(403);
      expect(res.json().errorCode, route.key).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
      expect(res.json().message, route.key).toBe(ADMIN_FORBIDDEN_MESSAGE);
    }
  });

  it.each([
    ['no role', undefined],
    ['an unknown role', 'viewer'],
  ])('denies a token with %s on every admin-guarded route (AC-7)', async (_name, role) => {
    for (const route of routes.filter(isAdminGuarded)) {
      const res = await callAs(route, role);
      expect(res.statusCode, route.key).toBe(403);
      expect(res.json().errorCode, route.key).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    }
  });

  it('causes no spawn and no database change for a denied setup token (AC-7)', async () => {
    const snapshot = () => ({
      servers: db.sqlite.prepare('SELECT * FROM servers').all(),
      users: db.sqlite.prepare('SELECT * FROM users').all(),
      mods: db.sqlite.prepare('SELECT * FROM server_mods').all(),
    });
    const before = snapshot();

    for (const route of routes.filter(isAdminGuarded)) {
      await callAs(route, 'setup');
    }

    expect(processManager.spawnCalls).toHaveLength(0);
    expect(processManager.killCalls).toHaveLength(0);
    expect(snapshot()).toEqual(before);
  });

  describe('root-only routes (operator accounts AC-2)', () => {
    const targets = () => routes.filter(r => r.hooks.includes(requireRoot));

    it('carries requireRoot on exactly the pinned routes, after authenticate', () => {
      expect(
        targets()
          .map(r => r.key)
          .sort(),
      ).toEqual([...ROOT_GUARDED_ROUTES].sort());
      for (const route of targets()) {
        expect(route.hooks.indexOf(app.authenticate), route.key).toBe(0);
      }
    });

    it('answers 401 without a session', async () => {
      for (const route of targets()) {
        const res = await app.inject({ method: route.method as 'GET', url: concreteUrl(route) });
        expect(res.statusCode, route.key).toBe(401);
      }
    });

    it('answers an admin 403 and changes nothing', async () => {
      const before = db.sqlite.prepare('SELECT * FROM users').all();

      for (const route of targets()) {
        const res = await callAs(route, 'admin');
        expect(res.statusCode, route.key).toBe(403);
        expect(res.json().errorCode, route.key).toBe('AUTH_FORBIDDEN_ROOT_REQUIRED');
      }

      expect(db.sqlite.prepare('SELECT * FROM users').all()).toEqual(before);
    });
  });

  describe('temporary password (operator accounts AC-9)', () => {
    const flaggedSession = () => {
      const user = insertUser(db, { mustChangePassword: true });
      return signSession(app, { sub: user.id });
    };
    const restricted = () =>
      routes.filter(r => !isPublic(r) && !TEMPORARY_PASSWORD_ROUTES.includes(r.key));
    const expectRefused = async (accessToken: string) => {
      for (const route of restricted()) {
        const res = await app.inject({
          method: route.method as 'GET',
          url: concreteUrl(route),
          headers: { authorization: `Bearer ${accessToken}` },
        });
        expect(res.statusCode, route.key).toBe(403);
        expect(res.json().errorCode, route.key).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
      }
    };

    it('opens exactly read-own-identity, change-own-password and sign-out', () => {
      expect([...TEMPORARY_PASSWORD_OPEN_ROUTES].sort()).toEqual(TEMPORARY_PASSWORD_ROUTES);
    });

    it('refuses every other route, module routes and streams included, and changes nothing', async () => {
      const { accessToken } = flaggedSession();
      const before = db.sqlite.prepare('SELECT * FROM users').all();
      expect(restricted().some(r => isModuleRoute(r.url))).toBe(true);
      expect(restricted().map(r => r.key)).toContain('GET /api/v1/realtime/sse');

      await expectRefused(accessToken);

      expect(db.sqlite.prepare('SELECT * FROM users').all()).toEqual(before);
      expect(processManager.spawnCalls).toHaveLength(0);
    });

    it('still refuses after a token refresh', async () => {
      const { refreshToken } = flaggedSession();
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        payload: { refreshToken },
      });
      expect(res.statusCode).toBe(200);

      await expectRefused(res.json().accessToken);
    });

    it('refuses a stream opened with a ticket issued before the flag was set', async () => {
      const user = insertUser(db);
      const { sid } = signSession(app, { sub: user.id });
      const { ticket } = app.sseTickets.issue({
        sub: user.id,
        username: user.username,
        role: 'admin',
        sid,
      });
      db.sqlite.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(user.id);

      const res = await app.inject({ method: 'GET', url: `/api/v1/realtime/sse?ticket=${ticket}` });

      expect(res.statusCode).toBe(403);
      expect(res.json().errorCode).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
    });

    it('lets the flagged account read its identity and sign out', async () => {
      const { accessToken } = flaggedSession();
      const headers = { authorization: `Bearer ${accessToken}` };

      const identity = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers });
      const logout = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers });

      expect(identity.json().mustChangePassword).toBe(true);
      expect(logout.statusCode).toBe(204);
    });
  });

  it.each(['POST /api/v1/auth/login', 'GET /api/v1/auth/me'])(
    'builds the inline role enum of %s from USER_ROLE_VALUES (AC-2)',
    key => {
      const route = routes.find(r => r.key === key);
      const match = /"role":\{"type":"string","enum":(\[[^\]]*\])\}/.exec(
        JSON.stringify(route?.schema),
      );
      expect(JSON.parse(match?.[1] ?? '[]')).toEqual([...USER_ROLE_VALUES]);
    },
  );
});
