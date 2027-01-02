import type { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LOG_RETENTION_DEFAULTS } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { DEFAULT_TEST_PASSWORD, insertUser } from '../__fixtures__/users';
import { loadEnv } from '../config/env';
import { setAuditTarget } from '../module-api';
import {
  createHarness,
  disposeHarnesses,
  GUID_ONE,
  type Harness,
  PASSWORD,
  RUNNING_ID,
  STOPPED_ID,
} from '../routes/__fixtures__/players-harness';

import { createFakeModule, FAKE_MODULE_ID } from './__fixtures__/fake-module';
import { buildApp } from './app';

afterEach(async () => {
  vi.restoreAllMocks();
  await disposeHarnesses();
});

const ADMIN = 'admin-admin-id';
const TAB = '00000000-0000-4000-a000-0000000000a1';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const call = (h: Harness, method: Method, url: string, payload?: object) =>
  h.app.inject({
    method,
    url: `/api/v1/${url}`,
    payload,
    headers: { authorization: `Bearer ${h.adminToken}` },
  });
/** The harness acting as another signed-in account. */
const as = (h: Harness, token: string): Harness => ({ ...h, adminToken: token });
const stopped = (h: Harness, method: Method, route: string, payload?: object) =>
  call(h, method, `servers/${STOPPED_ID}/${route}`, payload);
const running = (h: Harness, method: Method, route: string, payload?: object) =>
  call(h, method, `servers/${RUNNING_ID}/${route}`, payload);

const rows = (h: Harness) =>
  h.db.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all() as Record<string, unknown>[];
/** The one record the last request wrote; clears the table for the next step. */
const takeOne = (h: Harness) => {
  const all = rows(h);
  expect(all).toHaveLength(1);
  h.db.sqlite.exec('DELETE FROM audit_log');
  const { details, ...row } = all[0];
  return { ...row, details: details ? JSON.parse(details as string) : null };
};
/** The harness servers share default ports, which an edit or a config bootstrap would refuse. */
const uniquePorts = (h: Harness) =>
  h.db.sqlite
    .prepare('UPDATE servers SET query_port = 27999, rcon_port = 2999 WHERE id = ?')
    .run(STOPPED_ID);
/** A recognisable secret, built so the linter does not read it as a hard-coded one. */
const marker = (label: string) => `Marker-${label}-${randomUUID().slice(0, 8)}`;
const rootToken = (h: Harness) =>
  signSession(h.app, { role: 'root', username: 'owner' }).accessToken;

describe('one record per accepted action (AC-1)', () => {
  it('records the time, user, action and server of a lifecycle action', async () => {
    const h = await createHarness();
    const before = Date.now();

    const res = await running(h, 'POST', 'force-stop');

    expect(res.statusCode).toBe(200);
    const row = takeOne(h);
    expect(row).toMatchObject({
      action: 'serverForceStop',
      actor_type: 'user',
      actor: ADMIN,
      server_id: RUNNING_ID,
      server_name: 'Running',
      details: null,
    });
    expect(row).toHaveProperty('at', expect.any(Number));
    expect((row as { at: number }).at).toBeGreaterThanOrEqual(before);
  });

  it('records a delayed stop with its delay, and its cancel, not the execution (D-6)', async () => {
    const h = await createHarness();

    const delayed = await running(h, 'POST', 'stop', { delaySec: 300 });
    expect(delayed.statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'serverStop', details: { delaySec: 300 } });

    expect((await running(h, 'POST', 'stop/cancel')).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'serverStopCancel', server_name: 'Running' });
  });

  it('records add, rename and delete of a server, naming it even after deletion', async () => {
    const h = await createHarness();
    const added = await call(h, 'POST', 'servers', {
      name: 'Fresh',
      installPath: h.installDir,
      gamePort: 2502,
      rconPort: 2510,
    });
    expect(added.statusCode).toBe(201);
    const { id } = added.json();
    expect(takeOne(h)).toMatchObject({ action: 'serverAdd', server_id: id, server_name: 'Fresh' });

    expect((await call(h, 'PATCH', `servers/${id}`, { name: 'Renamed' })).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({
      action: 'serverEdit',
      server_name: 'Fresh',
      target: 'Renamed',
    });

    expect((await call(h, 'DELETE', `servers/${id}`)).statusCode).toBeLessThan(300);
    expect(takeOne(h)).toMatchObject({ action: 'serverDelete', server_name: 'Renamed' });
  });

  it('records a config bootstrap and save of serverDZ.cfg but not lock or validate', async () => {
    const h = await createHarness();
    const base = 'config/server-dz';
    uniquePorts(h);
    fs.mkdirSync(path.join(h.installDir, 'mpmissions/dayzOffline.chernarusplus'), {
      recursive: true,
    });

    expect((await stopped(h, 'POST', `${base}/lock`, { sessionToken: TAB })).statusCode).toBe(200);
    await stopped(h, 'POST', `${base}/lock/heartbeat`, { sessionToken: TAB });
    await stopped(h, 'POST', `${base}/validate`, { content: 'hostname = "x";' });
    expect(rows(h)).toEqual([]);

    const boot = await stopped(h, 'POST', `${base}/bootstrap`, { sessionToken: TAB });
    expect(boot.statusCode, boot.body).toBe(201);
    expect(takeOne(h)).toMatchObject({ action: 'configBootstrap', target: 'serverDZ.cfg' });

    const current = (await stopped(h, 'GET', base)).json();
    const saved = await stopped(h, 'PUT', base, {
      sessionToken: TAB,
      baseHash: current.contentHash,
      content: current.content,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'configSave', target: 'serverDZ.cfg' });

    await stopped(h, 'POST', `${base}/lock/release`, { sessionToken: TAB });
    expect(rows(h)).toEqual([]);
  });

  it('records the mod by name for add, edit, reorder and delete', async () => {
    const h = await createHarness();
    const added = await stopped(h, 'POST', 'mods', {
      sourceType: 'local',
      name: 'My Mod',
      folderName: '@MyMod',
    });
    expect(added.statusCode).toBe(201);
    const { id } = added.json();
    expect(takeOne(h)).toMatchObject({ action: 'modAdd', target: 'My Mod' });

    expect((await stopped(h, 'PATCH', `mods/${id}`, { enabled: false })).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'modEdit', target: 'My Mod' });

    expect((await stopped(h, 'PUT', 'mods/reorder', { modIds: [id] })).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'modReorder', details: { count: 1 } });

    expect((await stopped(h, 'DELETE', `mods/${id}`)).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'modDelete', target: 'My Mod' });
  });

  it('records a bulk request once, with the number of items and their names', async () => {
    const h = await createHarness();

    const res = await stopped(h, 'POST', 'mods/batch', {
      mods: [
        { workshopId: '1564026768', name: 'COT', folderName: '@COT' },
        { workshopId: '1559212036', name: 'CF', folderName: '@CF' },
      ],
    });

    expect(res.statusCode).toBe(201);
    expect(takeOne(h)).toMatchObject({
      action: 'modAdd',
      target: 'COT, CF',
      details: { count: 2 },
    });
  });

  it('truncates the names of a large bulk request to 500 characters', async () => {
    const h = await createHarness();
    const entries = Array.from({ length: 40 }, (_, i) => ({
      id: `765611980000000${String(i).padStart(2, '0')}`,
    }));

    const res = await stopped(h, 'POST', 'whitelist', { entries });

    expect(res.statusCode).toBe(201);
    const row = takeOne(h) as unknown as { target: string; details: object };
    expect(row.details).toEqual({ count: 40 });
    expect(row.target).toHaveLength(500);
    expect(row.target.startsWith(entries[0].id)).toBe(true);
  });

  it('records a kick and bans with the stored player name, reason and ban length', async () => {
    const h = await createHarness();
    h.db.sqlite
      .prepare(
        `INSERT INTO server_players (server_id, guid, last_name, last_ip, first_seen_at, last_seen_at)
         VALUES (?, ?, 'Survivor', '203.0.113.9', 1, 1)`,
      )
      .run(RUNNING_ID, GUID_ONE);

    const kick = await running(h, 'POST', 'players/0/kick', { guid: GUID_ONE, reason: 'AFK' });
    expect(kick.statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({
      action: 'playerKick',
      target: 'Survivor',
      details: { reason: 'AFK' },
    });

    const ban = await running(h, 'POST', 'players/0/ban', {
      guid: GUID_ONE,
      durationMinutes: 0,
      reason: '',
    });
    expect(ban.statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({
      action: 'playerBan',
      target: 'Survivor',
      details: { durationMinutes: 0 },
    });
  });

  it('records a sent message with its trimmed text and no target', async () => {
    const h = await createHarness();

    const res = await running(h, 'POST', 'broadcast', { message: '  Привіт #1  ' });

    expect(res.statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({
      action: 'serverBroadcast',
      actor: ADMIN,
      server_id: RUNNING_ID,
      server_name: 'Running',
      target: null,
      details: { message: 'Привіт #1' },
    });
  });

  it('records nothing for a rejected or failed message', async () => {
    const h = await createHarness();

    const rejected = await running(h, 'POST', 'broadcast', { message: '' });
    h.players.loginResult = { ok: false, error: 'unreachable', message: 'x' };
    const failed = await running(h, 'POST', 'broadcast', { message: 'Hi' });

    expect([rejected.statusCode, failed.statusCode]).toEqual([400, 502]);
    expect(rows(h)).toEqual([]);
  });

  it('records an offline ban, the unban, and whitelist changes by their target', async () => {
    const h = await createHarness();

    const ban = await stopped(h, 'POST', 'bans', {
      target: GUID_ONE,
      durationMinutes: 60,
      reason: 'Cheating',
    });
    expect(ban.statusCode).toBe(201);
    expect(takeOne(h)).toMatchObject({
      action: 'playerBan',
      target: GUID_ONE,
      details: { durationMinutes: 60, reason: expect.stringContaining('Cheating') },
    });

    expect((await stopped(h, 'DELETE', `bans/${GUID_ONE}`)).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'playerUnban', target: GUID_ONE });

    const id = '76561198000000001';
    const listed = await stopped(h, 'POST', 'whitelist', { entries: [{ id }] });
    expect(listed.statusCode).toBe(201);
    expect(takeOne(h)).toMatchObject({ action: 'whitelistAdd', target: id });

    expect((await stopped(h, 'DELETE', `whitelist/${id}`)).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'whitelistRemove', target: id });
  });

  it('records restart schedules by their time, including a deleted one', async () => {
    const h = await createHarness();
    const added = await stopped(h, 'POST', 'restart-schedules', { timeOfDay: '03:15' });
    expect(added.statusCode).toBe(201);
    const { id } = added.json();
    expect(takeOne(h)).toMatchObject({ action: 'scheduleAdd', target: '03:15' });

    await stopped(h, 'PATCH', `restart-schedules/${id}`, { timeOfDay: '04:30' });
    expect(takeOne(h)).toMatchObject({ action: 'scheduleEdit', target: '04:30' });

    await stopped(h, 'DELETE', `restart-schedules/${id}`);
    expect(takeOne(h)).toMatchObject({ action: 'scheduleDelete', target: '04:30' });
  });

  it('records a backup deletion with the ids and count', async () => {
    const h = await createHarness();
    const ids = ['backup-20260101-000000-000Z.zip', 'backup-20260102-000000-000Z.zip'];

    const res = await stopped(h, 'POST', 'backups/delete', { ids });

    expect(res.statusCode, res.body).toBe(200);
    expect(takeOne(h)).toMatchObject({
      action: 'backupDelete',
      target: ids.join(', '),
      details: { count: 2 },
    });
  });

  it('records clearing the log alerts', async () => {
    const h = await createHarness();

    expect((await stopped(h, 'DELETE', 'logs/alerts')).statusCode).toBeLessThan(300);
    expect(takeOne(h)).toMatchObject({ action: 'logAlertsClear', server_name: 'Stopped' });
  });

  it('records saving the log retention policy', async () => {
    const h = await createHarness();

    const res = await stopped(h, 'PUT', 'logs/retention', LOG_RETENTION_DEFAULTS);

    expect(res.statusCode, res.body).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'logRetention', server_name: 'Stopped' });
  });

  it('records a task cancel with the task label and its server', async () => {
    const h = await createHarness();
    const task = h.app.taskRegistry.startSteamCmdTask({
      kind: 'mod_download',
      serverId: STOPPED_ID,
      label: 'Downloading COT',
      run: ({ signal }) =>
        new Promise<void>(resolve => signal.addEventListener('abort', () => resolve())),
    });

    const res = await call(h, 'POST', `tasks/${task.id}/cancel`);

    expect(res.statusCode, res.body).toBeLessThan(300);
    expect(takeOne(h)).toMatchObject({
      action: 'taskCancel',
      target: 'Downloading COT',
      server_id: STOPPED_ID,
      server_name: 'Stopped',
    });
  });

  it('records the root setup with the new username', async () => {
    const h = await createHarness();
    const setup = signSession(h.app, { role: 'setup', username: 'setup-account' }).accessToken;

    const password = marker('Root');
    const res = await call(as(h, setup), 'POST', 'setup/root', {
      username: 'owner',
      password,
      confirmPassword: password,
    });

    expect(res.statusCode, res.body).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'rootSetup', target: 'owner' });
  });

  it('records operator management with the username, even of a deleted account', async () => {
    const h = await createHarness();
    const token = rootToken(h);
    const op = (method: Method, url: string, payload?: object) =>
      call(as(h, token), method, `operators${url}`, payload);

    const created = await op('POST', '', { username: 'helper' });
    expect(created.statusCode).toBe(200);
    const { id } = created.json().operator;
    expect(takeOne(h)).toMatchObject({
      action: 'operatorCreate',
      actor: 'owner',
      target: 'helper',
      server_name: null,
    });

    for (const [method, url, payload, action] of [
      ['PATCH', `/${id}`, { disabled: true }, 'operatorDisable'],
      ['PATCH', `/${id}`, { disabled: false }, 'operatorEnable'],
      ['POST', `/${id}/reset-password`, undefined, 'operatorResetPassword'],
      ['POST', `/${id}/revoke-sessions`, undefined, 'operatorRevokeSessions'],
      ['DELETE', `/${id}`, undefined, 'operatorDelete'],
    ] as const) {
      expect((await op(method, url, payload)).statusCode, action).toBeLessThan(300);
      expect(takeOne(h)).toMatchObject({ action, target: 'helper' });
    }
  });

  it('records own account changes', async () => {
    const h = await createHarness();
    const user = insertUser(h.db, { username: 'carol' });
    const own = signSession(h.app, { sub: user.id, username: 'carol' }).accessToken;
    const other = signSession(h.app, { sub: user.id, username: 'carol' }).sid;
    const act = (method: Method, url: string, payload?: object) =>
      call(as(h, own), method, url, payload);

    expect((await act('PATCH', 'profile', { displayName: 'Carol' })).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'profileEdit', actor: 'carol' });

    expect((await act('DELETE', `auth/sessions/${other}`)).statusCode).toBeLessThan(300);
    expect(takeOne(h)).toMatchObject({ action: 'sessionEnd', actor: 'carol' });

    signSession(h.app, { sub: user.id, username: 'carol' });
    expect((await act('POST', 'auth/sessions/revoke-others')).statusCode).toBe(200);
    expect(takeOne(h)).toMatchObject({ action: 'sessionsEndOthers', details: { count: 1 } });

    const changed = await act('POST', 'profile/change-password', {
      currentPassword: DEFAULT_TEST_PASSWORD,
      newPassword: 'Another-Pass-456!',
      confirmPassword: 'Another-Pass-456!',
    });
    expect(changed.statusCode).toBeLessThan(300);
    expect(takeOne(h)).toMatchObject({ action: 'passwordChange', actor: 'carol' });
  });
});

describe('no record for refused, failed or unrecorded requests (AC-2)', () => {
  it.each([
    ['400 invalid body', 'POST', `servers/${STOPPED_ID}/restart-schedules`, { timeOfDay: '99' }],
    ['404 unknown server', 'POST', `servers/${randomUUID()}/start`, undefined],
    ['409 refused by state', 'POST', `servers/${RUNNING_ID}/start`, undefined],
    ['404 unknown task', 'POST', `tasks/${randomUUID()}/cancel`, undefined],
    ['403 root only', 'POST', 'operators', { username: 'helper' }],
    ['a path check', 'POST', `servers/${STOPPED_ID}/validate-paths`, {}],
    ['a cleanup preview', 'POST', `servers/${STOPPED_ID}/logs/cleanup/preview`, {}],
    ['a read', 'GET', `servers/${STOPPED_ID}`, undefined],
    ['sign-out', 'POST', 'auth/logout', undefined],
    ['a realtime ticket', 'POST', 'realtime/ticket', undefined],
  ] as const)('adds nothing for %s', async (_name, method, url, payload) => {
    const h = await createHarness();

    await call(h, method, url, payload);

    expect(rows(h)).toEqual([]);
  });

  it('adds nothing without a session', async () => {
    const h = await createHarness();

    const res = await h.app.inject({
      method: 'POST',
      url: `/api/v1/servers/${RUNNING_ID}/force-stop`,
    });

    expect(res.statusCode).toBe(401);
    expect(rows(h)).toEqual([]);
  });
});

describe('secrets (AC-15)', () => {
  it('stores no password, temporary password or RCON password from recorded requests', async () => {
    const h = await createHarness();
    const token = rootToken(h);
    const [oldValue, newValue, rconValue, steamValue] = ['Old', 'New', 'Rcon', 'Steam'].map(marker);
    const user = insertUser(h.db, { username: 'carol', password: oldValue });
    const own = signSession(h.app, { sub: user.id, username: 'carol' }).accessToken;

    const created = await call(as(h, token), 'POST', 'operators', { username: 'helper' });
    const { id } = created.json().operator;
    const reset = await call(as(h, token), 'POST', `operators/${id}/reset-password`);
    const changed = await call(as(h, own), 'POST', 'profile/change-password', {
      currentPassword: oldValue,
      newPassword: newValue,
      confirmPassword: newValue,
    });
    uniquePorts(h);
    const edited = await call(h, 'PATCH', `servers/${STOPPED_ID}`, {
      rconPassword: rconValue,
    });
    const steam = await call(h, 'PATCH', 'settings/steam', {
      authMode: 'account',
      steamUsername: 'MarkerSteamUser',
      steamPassword: steamValue,
    });

    // A Guard code is five characters; the stub accepts it as Steam would.
    const code = randomUUID().slice(0, 5).toUpperCase();
    const respond = vi
      .spyOn(h.app.steamSettingsService, 'respondToChallenge')
      .mockResolvedValue({} as never);
    const guard = await call(h, 'POST', 'settings/steam/challenge/respond', {
      challengeId: TAB,
      code,
    });
    expect(respond).toHaveBeenCalledWith(TAB, code);

    for (const [name, res] of Object.entries({ created, reset, changed, edited, steam, guard })) {
      expect(res.statusCode, `${name} ${res.body}`).toBeLessThan(300);
    }
    expect(rows(h)).toHaveLength(6);
    // Without ids and times, so a five-character code cannot match them by chance.
    const dump = JSON.stringify(
      rows(h).map(r => [r.actor, r.server_name, r.target, r.details, r.client_address]),
    );
    for (const secret of [
      oldValue,
      newValue,
      rconValue,
      steamValue,
      code,
      PASSWORD,
      created.json().temporaryPassword,
      reset.json().temporaryPassword,
    ]) {
      expect(dump).not.toContain(secret);
    }
  });
});

describe('module routes are recorded without declaring anything (AC-1)', () => {
  async function moduleApp() {
    const db: DatabaseInstance = initDatabase({ dbPath: ':memory:' });
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db,
      modules: [createFakeModule().entry],
    });
    await app.ready();
    const token = signSession(app, { sub: 'admin-id' }).accessToken;
    return { app, db, token };
  }

  it('records a module POST with the module as target, and nothing for its GET', async () => {
    const { app, db, token } = await moduleApp();
    const headers = { authorization: `Bearer ${token}` };
    const url = `/api/v1/modules/${FAKE_MODULE_ID}/ping`;

    await app.inject({ method: 'GET', url, headers });
    const res = await app.inject({ method: 'POST', url, headers });

    expect(res.statusCode).toBe(200);
    expect(db.sqlite.prepare('SELECT action, actor, target FROM audit_log').all()).toEqual([
      { action: 'moduleItemAdd', actor: ADMIN, target: FAKE_MODULE_ID },
    ]);
    await app.close();
    db.close();
  });
});

describe('module toggle and module items (AC-1)', () => {
  const items: FastifyPluginAsync = async scope => {
    scope.post('/maps', async request => {
      setAuditTarget(request, 'Namalsk');
      return {};
    });
    scope.put('/maps/:mapId', async () => ({}));
    scope.delete('/maps/:mapId', async () => ({}));
    scope.post('/preview', { config: { audit: false } }, async () => ({}));
  };

  async function withModule() {
    const db = initDatabase({ dbPath: ':memory:' });
    const fake = createFakeModule().entry;
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db,
      modules: [{ ...fake, part: { routes: fake.part.routes, appRoutes: items } }],
    });
    await app.ready();
    const headers = {
      authorization: `Bearer ${signSession(app, { sub: 'admin-id' }).accessToken}`,
    };
    const written = () =>
      db.sqlite.prepare('SELECT action, target FROM audit_log ORDER BY id').all();
    return { app, db, headers, written };
  }

  it('names the module and the item of add, change and remove, and honours an opt-out', async () => {
    const { app, db, headers, written } = await withModule();
    const base = `/api/v1/modules/${FAKE_MODULE_ID}`;

    for (const [method, url] of [
      ['POST', '/maps'],
      ['PUT', '/maps/chiemsee'],
      ['DELETE', '/maps/chiemsee'],
      ['POST', '/preview'],
    ] as const) {
      const res = await app.inject({ method, url: `${base}${url}`, headers });
      expect(res.statusCode, `${method} ${url}`).toBe(200);
    }

    expect(written()).toEqual([
      { action: 'moduleItemAdd', target: `${FAKE_MODULE_ID} / Namalsk` },
      { action: 'moduleItemChange', target: `${FAKE_MODULE_ID} / chiemsee` },
      { action: 'moduleItemRemove', target: `${FAKE_MODULE_ID} / chiemsee` },
    ]);
    await app.close();
    db.close();
  });

  it.each([
    ['on', 'moduleEnable'],
    ['off', 'moduleDisable'],
    ['auto', 'moduleAuto'],
  ])('records setting a module to %s as %s', async (state, action) => {
    const { app, db, headers, written } = await withModule();
    const now = new Date();
    db.db
      .insert(servers)
      .values({
        id: RUNNING_ID,
        name: 'Alpha',
        installPath: 'C:/dayz',
        profilePath: 'profiles',
        missionPath: 'mpmissions/x',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const res = await app.inject({
      method: 'PUT',
      url: `/api/v1/servers/${RUNNING_ID}/modules/${FAKE_MODULE_ID}`,
      headers,
      payload: { state },
    });

    expect(res.statusCode, res.body).toBe(200);
    expect(written()).toEqual([{ action, target: FAKE_MODULE_ID }]);
    await app.close();
    db.close();
  });
});

describe('scheduled restart (AC-3)', () => {
  it('records the restart as Aegis with the server and the schedule time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 11, 59, 0));
    const h = await createHarness();
    h.db.sqlite.prepare('DELETE FROM server_restart_schedules').run();
    const added = await running(h, 'POST', 'restart-schedules', { timeOfDay: '12:00' });
    expect(added.statusCode, added.body).toBe(201);
    h.db.sqlite.exec('DELETE FROM audit_log');

    await h.app.restartScheduler.tick();

    expect(takeOne(h)).toMatchObject({
      action: 'scheduledRestart',
      actor_type: 'system',
      actor: null,
      server_id: RUNNING_ID,
      server_name: 'Running',
      target: '12:00',
    });
    vi.useRealTimers();
  });
});

describe('storage failure (AC-16)', () => {
  it('still answers the action normally and logs an error naming it', async () => {
    const lines: { level: number; action?: string }[] = [];
    const db = initDatabase({ dbPath: ':memory:' });
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'error',
      }),
      db,
      logStream: new Writable({
        write(chunk, _enc, done) {
          lines.push(JSON.parse(String(chunk)));
          done();
        },
      }),
    });
    await app.ready();
    const { accessToken } = signSession(app, { role: 'root', username: 'owner' });
    db.sqlite.exec('DROP TABLE audit_log');

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/operators',
      payload: { username: 'helper' },
      headers: { authorization: `Bearer ${accessToken}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().temporaryPassword).toEqual(expect.any(String));
    expect(lines).toContainEqual(expect.objectContaining({ level: 50, action: 'operatorCreate' }));
    await app.close();
    db.close();
  });
});

describe('purge wiring (AC-10)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const insertAged = (db: DatabaseInstance, ageMs: number) =>
    db.sqlite
      .prepare(
        `INSERT INTO audit_log (at, first_at, action, actor_type) VALUES (?, ?, 'signIn', 'user')`,
      )
      .run(Date.now() - ageMs, Date.now() - ageMs);
  const total = (db: DatabaseInstance) => db.sqlite.prepare('SELECT * FROM audit_log').all().length;

  it('purges expired records at start and again on a daily timer', async () => {
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const db = initDatabase({ dbPath: ':memory:' });
    insertAged(db, 181 * DAY);
    insertAged(db, DAY);
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db,
    });

    await app.ready();
    expect(total(db)).toBe(1);

    insertAged(db, 181 * DAY);
    for (const [run, ms] of intervals.mock.calls) if (ms === DAY) (run as () => void)();
    expect(total(db)).toBe(1);
    expect(intervals.mock.calls.filter(([, ms]) => ms === DAY)).not.toHaveLength(0);

    await app.close();
    db.close();
  });
});
