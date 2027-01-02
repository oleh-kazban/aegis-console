import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  apiErrorResponseSchema,
  type BackgroundTaskDto,
  serverBackupDownloadTicketSchema,
  serverBackupListResponseSchema,
  taskAcceptedResponseSchema,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  initDatabase,
  serverRestartSchedules,
  servers,
} from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { readZipEntries } from '../services/archive/zip-reader';
import { ServerBackupService } from '../services/backups/server-backup.service';
import { A2sQueryError } from '../services/query/a2s-info';

const noAnswer = () => Promise.reject(new A2sQueryError('TIMEOUT', 'no answer'));
const OLD = [1, 2, 3].map(n => `backup-2020010${n}-000000-000Z.zip`);
const OLD_RESTART = 'backup-20200104-000000-000Z-pre-restart.zip';
const SAFETY = [
  'backup-20190101-000000-000Z-pre-restore.zip',
  'backup-20190102-000000-000Z-pre-wipe.zip',
];

describe('Backup download, retention and the backup before a restart', { timeout: 30_000 }, () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let root: string;
  let install: string;
  let serverId: string;
  let otherId: string;
  let headers: { authorization: string };

  const write = (relative: string, content = relative): void => {
    const target = path.join(install, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const backupDir = (id = serverId) => path.join(root, 'data', 'backups', 'servers', id);
  const files = () => (fs.existsSync(backupDir()) ? fs.readdirSync(backupDir()).sort() : []);
  const seed = (names: string[], content = 'archive bytes') => {
    fs.mkdirSync(backupDir(), { recursive: true });
    for (const name of names) fs.writeFileSync(path.join(backupDir(), name), content);
  };
  const url = (id = serverId) => `/api/v1/servers/${id}/backups`;
  const listed = async (id = serverId) =>
    serverBackupListResponseSchema.parse(
      (await app.inject({ method: 'GET', url: url(id), headers })).json(),
    );
  const setRetention = (keepLast: unknown, id = serverId, auth = headers) =>
    app.inject({
      method: 'PUT',
      url: `${url(id)}/retention`,
      headers: auth,
      payload: { keepLast },
    });
  const finished = (task: BackgroundTaskDto) =>
    vi.waitFor(
      () => {
        const current = app.taskRegistry.get(task.id);
        if (!current || current.state === 'running') throw new Error('still running');
        return current;
      },
      { timeout: 15_000 },
    );
  const backUp = async () => {
    const response = await app.inject({ method: 'POST', url: url(), headers });
    return finished(taskAcceptedResponseSchema.parse(response.json()).task);
  };
  const audit = (action: string) =>
    db.sqlite.prepare('SELECT * FROM audit_log WHERE action = ?').all(action) as Record<
      string,
      unknown
    >[];
  const newest = () => files().filter(name => !OLD.includes(name) && !SAFETY.includes(name));

  const build = async () => {
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: path.join(root, 'data'),
      }),
      db,
      skipLifecycleReconcile: true,
      a2sQuery: noAnswer,
    });
    await app.ready();
    headers = {
      authorization: `Bearer ${signSession(app, { sub: 'a', username: 'anna', role: 'admin' }).accessToken}`,
    };
  };

  const addServer = async (name: string, installPath: string, port: number) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/servers',
        headers,
        payload: {
          name,
          installPath,
          gamePort: port,
          queryPort: port + 1,
          rconPort: port + 2,
        },
      })
    ).json().id as string;

  beforeEach(async () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-retention-')));
    install = path.join(root, 'server');
    write(
      'serverDZ.cfg',
      'class Missions { class DayZ { template="dayzOffline.chernarusplus"; }; };',
    );
    write('mpmissions/dayzOffline.chernarusplus/storage_1/players.db');
    write('profiles/ExpansionMod/ATM/player.json');
    fs.mkdirSync(path.join(root, 'other'));
    db = initDatabase({ dbPath: ':memory:' });
    await build();
    serverId = await addServer('Chernarus', install, 2302);
    otherId = await addServer('Livonia', path.join(root, 'other'), 2402);
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await app.close();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe('download (DSM-00216)', () => {
    const id = OLD[0];
    const ticketFor = (backupId = id, server = serverId, auth = headers) =>
      app.inject({
        method: 'POST',
        url: `${url(server)}/${backupId}/download-ticket`,
        headers: auth,
      });
    const ticket = async (backupId = id) =>
      serverBackupDownloadTicketSchema.parse((await ticketFor(backupId)).json()).ticket;
    const get = (query: string, backupId = id, server = serverId, auth?: typeof headers) =>
      app.inject({
        method: 'GET',
        url: `${url(server)}/${backupId}/download${query}`,
        headers: auth,
      });
    const bytes = Buffer.from([0x50, 0x4b, 0, 1, 2, 255, 128, 10]);
    const seedBytes = (name = id) => {
      seed([]);
      fs.writeFileSync(path.join(backupDir(), name), bytes);
    };
    const viewer = () => ({
      authorization: `Bearer ${signSession(app, { sub: 'v', role: 'viewer' as never }).accessToken}`,
    });

    it.each([id, OLD_RESTART, ...SAFETY])('sends the stored bytes of %s by name', async name => {
      seedBytes(name);

      const response = await get(`?ticket=${await ticket(name)}`, name);

      expect(response.statusCode).toBe(200);
      expect(response.rawPayload.equals(bytes)).toBe(true);
      expect(response.headers).toMatchObject({
        'content-type': 'application/zip',
        'content-length': String(bytes.length),
        'content-disposition': `attachment; filename="${name}"`,
        'cache-control': 'no-store',
      });
    });

    it('works while the server runs and a file task holds its files', async () => {
      seedBytes();
      db.db.update(servers).set({ status: 'running' }).run();
      let release: () => void = () => undefined;
      const task = app.taskRegistry.startBackupTask({
        kind: 'server_restore',
        serverId,
        lockedServerIds: [serverId],
        label: 'Restore',
        run: () => new Promise<void>(resolve => (release = resolve)),
      });

      const response = await get(`?ticket=${await ticket()}`);

      expect(response.rawPayload.equals(bytes)).toBe(true);
      release();
      await finished(task);
    });

    it('also accepts an admin Bearer header instead of a ticket', async () => {
      seedBytes();

      const response = await get('', id, serverId, headers);

      expect(response.rawPayload.equals(bytes)).toBe(true);
    });

    it('answers 401 without credentials and 403 to a non-admin, on both routes', async () => {
      seedBytes();
      const anonymous = [await get(''), await ticketFor(id, serverId, {} as typeof headers)];
      const refused = [
        await get('', id, serverId, viewer()),
        await ticketFor(id, serverId, viewer()),
      ];

      expect(anonymous.map(r => r.statusCode)).toEqual([401, 401]);
      expect(refused.map(r => r.statusCode)).toEqual([403, 403]);
      for (const response of [...anonymous, ...refused]) {
        expect(response.headers['content-type']).toContain('application/json');
      }
      expect(audit('backupDownload')).toEqual([]);
    });

    it('accepts a ticket only once and only for its own backup and server', async () => {
      seedBytes(OLD[0]);
      seedBytes(OLD[1]);
      fs.mkdirSync(backupDir(otherId), { recursive: true });
      fs.writeFileSync(path.join(backupDir(otherId), id), 'other');
      const used = await ticket();
      expect((await get(`?ticket=${used}`)).statusCode).toBe(200);

      const answers = [
        await get(`?ticket=${used}`),
        await get(`?ticket=${await ticket()}`, OLD[1]),
        await get(`?ticket=${await ticket()}`, id, otherId),
        await get('?ticket=nonsense'),
      ];

      for (const response of answers) {
        expect([response.statusCode, response.json().errorCode]).toEqual([
          401,
          'AUTH_SSE_TICKET_INVALID',
        ]);
      }
    });

    it('does not let an SSE ticket download, nor a download ticket open the stream', async () => {
      seedBytes();
      const sse = (
        await app.inject({ method: 'POST', url: '/api/v1/realtime/ticket', headers })
      ).json().ticket as string;
      const download = await ticket();

      const downloaded = await get(`?ticket=${sse}`);
      const streamed = await app.inject({
        method: 'GET',
        url: `/api/v1/realtime/sse?ticket=${download}`,
      });

      expect(downloaded.statusCode).toBe(401);
      expect(streamed.statusCode).toBe(401);
    });

    it('refuses a ticket after 30 seconds', async () => {
      seedBytes();
      // The store keeps the clock it was built with.
      await app.close();
      vi.useFakeTimers({ toFake: ['Date'] });
      await build();
      const late = await ticket();
      vi.setSystemTime(Date.now() + 31_000);

      expect((await get(`?ticket=${late}`)).statusCode).toBe(401);
    });

    it('refuses the ticket of a session that has ended', async () => {
      seedBytes();
      const issued = await ticket();
      await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers });

      expect((await get(`?ticket=${issued}`)).json().errorCode).toBe('AUTH_SESSION_INVALID');
    });

    it.each([
      ['a missing backup', OLD[1], 404],
      ['a folder under a backup name', OLD[2], 404],
      ['a traversal id', encodeURIComponent('../../../server/serverDZ.cfg'), 400],
      ['a temporary file', `.${OLD[0]}.abcdef.tmp`, 400],
      ['another file name', 'serverDZ.cfg', 400],
    ])('answers %s with an error and no content', async (_case, backupId, status) => {
      seed([OLD[0], `.${OLD[0]}.abcdef.tmp`]);
      fs.mkdirSync(path.join(backupDir(), OLD[2]));

      const issued = await ticketFor(backupId);
      const direct = await get('', backupId, serverId, headers);

      for (const response of [issued, direct]) {
        expect(response.statusCode).toBe(status);
        expect(response.headers['content-type']).toContain('application/json');
        expect(response.body).not.toContain('archive bytes');
      }
      expect(audit('backupDownload')).toEqual([]);
    });

    it('does not find a backup of another server, or an unknown server', async () => {
      seed([id]);
      const unknown = '99999999-9999-4999-8999-999999999999';

      const other = await ticketFor(id, otherId);
      const nobody = await ticketFor(id, unknown);
      const direct = await get('', id, unknown, headers);

      expect(apiErrorResponseSchema.parse(other.json()).errorCode).toBe('SERVER_BACKUP_NOT_FOUND');
      expect([nobody.json().errorCode, direct.json().errorCode]).toEqual([
        'SERVER_NOT_FOUND',
        'SERVER_NOT_FOUND',
      ]);
    });

    it('refuses the ticket of an account that must change its password since', async () => {
      seedBytes();
      const issued = await ticket();
      db.sqlite.prepare('UPDATE users SET must_change_password = 1').run();

      const response = await get(`?ticket=${issued}`);

      expect(response.json().errorCode).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
      expect(audit('backupDownload')).toEqual([]);
    });

    it('does not report an unreadable backup folder as a missing backup', async () => {
      seed([]);
      // A link to itself: the open fails with something other than "not found".
      const loop = path.join(backupDir(), id);
      fs.symlinkSync(loop, loop, 'junction');

      const response = await ticketFor();

      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(response.statusCode).not.toBe(400);
    });

    it('never turns an id that is not a backup name into a path', async () => {
      await expect(
        app.serverBackups.openDownload(serverId, '../../../server/serverDZ.cfg'),
      ).rejects.toMatchObject({ errorCode: 'SERVER_BACKUP_NOT_FOUND' });
    });

    it('records who downloaded which backup of which server', async () => {
      seed([id]);
      const issued = await ticket();
      expect(audit('backupDownload')).toEqual([]);

      await get(`?ticket=${issued}`);

      expect(audit('backupDownload')).toEqual([
        expect.objectContaining({ actor: 'anna', server_id: serverId, target: id }),
      ]);
    });

    it('does not let an open download hold up the shutdown', async () => {
      seed([]);
      fs.writeFileSync(path.join(backupDir(), id), Buffer.alloc(64 * 1024 * 1024));
      const issued = await ticket();
      const base = await app.listen({ port: 0, host: '127.0.0.1' });
      const response = await fetch(`${base}${url()}/${id}/download?ticket=${issued}`);
      expect(response.status).toBe(200);

      await app.close();

      await expect(response.arrayBuffer()).rejects.toThrow();
      await build();
    });
  });

  describe('keep the latest N (DSM-00220)', () => {
    it('is off for a server: the list says so and a backup deletes nothing', async () => {
      seed([...OLD, ...SAFETY]);

      expect((await listed()).keepLast).toBeNull();
      expect((await backUp()).state).toBe('succeeded');

      expect(files()).toHaveLength(6);
      expect(audit('backupPrune')).toEqual([]);
    });

    it.each([1, 1000])('stores %i for this server only, without deleting', async value => {
      seed(OLD);

      const response = await setRetention(value);

      expect([response.statusCode, response.json()]).toEqual([200, { keepLast: value }]);
      expect((await listed()).keepLast).toBe(value);
      expect((await listed(otherId)).keepLast).toBeNull();
      expect(files()).toEqual(OLD);
      expect(audit('backupRetention')).toEqual([
        expect.objectContaining({ server_id: serverId, target: String(value) }),
      ]);
    });

    it('survives a restart of Aegis and can be switched off again', async () => {
      await setRetention(5);
      await app.close();
      await build();
      expect((await listed()).keepLast).toBe(5);

      expect((await setRetention(null)).statusCode).toBe(200);

      expect((await listed()).keepLast).toBeNull();
      expect(
        audit('backupRetention')
          .map(row => row.target)
          .sort(),
      ).toEqual(['5', 'all']);
    });

    it.each(['', 0, -1, 1.5, 1001, '3', undefined])(
      'refuses %j with a field error and keeps the setting',
      async value => {
        await setRetention(7);

        const response = await setRetention(value);

        expect(response.statusCode).toBe(400);
        expect(response.json().fieldErrors).toHaveProperty('keepLast');
        expect((await listed()).keepLast).toBe(7);
      },
    );

    it('cannot be changed by a non-admin, and unknown servers answer 404', async () => {
      const viewer = {
        authorization: `Bearer ${signSession(app, { sub: 'v', role: 'viewer' as never }).accessToken}`,
      };

      expect((await setRetention(2, serverId, viewer)).statusCode).toBe(403);
      expect((await setRetention(2, '99999999-9999-4999-8999-999999999999')).statusCode).toBe(404);
      expect((await listed()).keepLast).toBeNull();
    });

    it('can be changed while a backup holds the files', async () => {
      let release: () => void = () => undefined;
      const task = app.taskRegistry.startBackupTask({
        kind: 'server_backup',
        serverId,
        lockedServerIds: [serverId],
        label: 'Backup',
        run: () => new Promise<void>(resolve => (release = resolve)),
      });
      await Promise.resolve();

      expect((await setRetention(2)).statusCode).toBe(200);

      release();
      await finished(task);
    });

    it('keeps the newest N manual and before-restart backups, the new one included', async () => {
      seed([...OLD, OLD_RESTART, ...SAFETY, 'notes.txt']);
      await setRetention(3);

      expect((await backUp()).state).toBe('succeeded');

      const added = files().filter(
        name => ![...OLD, OLD_RESTART, ...SAFETY, 'notes.txt'].includes(name),
      );
      expect(added).toHaveLength(1);
      expect(files()).toEqual([...added, OLD[2], OLD_RESTART, ...SAFETY, 'notes.txt'].sort());
    });

    it('keeps only the new backup for N = 1', async () => {
      seed(OLD);
      await setRetention(1);

      await backUp();

      expect(files()).toHaveLength(1);
      expect(OLD).not.toContain(files()[0]);
    });

    it('deletes nothing when there are N backups, safety backups not counted', async () => {
      seed([...OLD, ...SAFETY]);
      await setRetention(4);

      await backUp();

      expect(files()).toHaveLength(6);
    });

    it('records each pruned backup as a system action', async () => {
      seed(OLD);
      await setRetention(2);

      await backUp();

      const records = audit('backupPrune');
      expect(records.map(row => row.target).sort()).toEqual([OLD[0], OLD[1]]);
      for (const record of records) {
        expect(record).toMatchObject({ actor_type: 'system', server_id: serverId });
      }
    });

    it('prunes nothing after a failed or a cancelled backup', async () => {
      seed(OLD);
      await setRetention(1);
      const started = await app.inject({ method: 'POST', url: url(), headers });
      const { task } = taskAcceptedResponseSchema.parse(started.json());
      app.taskRegistry.cancel(task.id);
      expect((await finished(task)).state).toBe('cancelled');
      fs.rmSync(path.join(install, 'profiles'), { recursive: true });

      expect((await backUp()).state).toBe('failed');

      expect(files()).toEqual(OLD);
    });

    it.each([
      ['restore', () => `${url()}/${OLD[0]}/restore`, 'CONFIRM_RESTORE'],
      ['wipe', () => `/api/v1/servers/${serverId}/wipe`, 'CONFIRM_WIPE'],
    ])('prunes nothing when a %s writes its safety backup', async (kind, target, confirm) => {
      // A real backup to restore from.
      await backUp();
      const [source] = files();
      seed(OLD.slice(1));
      await setRetention(1);
      const before = files();

      const response = await app.inject({
        method: 'POST',
        url: kind === 'restore' ? `${url()}/${source}/restore` : target(),
        headers,
        payload: { confirm },
      });
      const task = await finished(taskAcceptedResponseSchema.parse(response.json()).task);

      expect(task.state).toBe('succeeded');
      expect(files()).toEqual(expect.arrayContaining(before));
      expect(files()).toHaveLength(before.length + 1);
    });

    it('keeps a backup that a file change still needs', async () => {
      seed(OLD);
      await setRetention(1);
      const { inUse } = app.serverBackups as unknown as { inUse: Set<string> };
      inUse.add(`${serverId}/${OLD[0]}`);

      const task = await backUp();

      expect(task.state).toBe('succeeded');
      expect(files()).toHaveLength(2);
      expect(files()).toContain(OLD[0]);
    });

    it('succeeds with a warning naming the one it could not delete, and deletes the rest', async () => {
      seed(OLD.slice(1));
      // A folder under a backup name cannot be unlinked.
      fs.mkdirSync(path.join(backupDir(), OLD[0]));
      await setRetention(1);

      const task = await backUp();

      expect(task).toMatchObject({ state: 'succeeded', partial: true });
      expect(task.message).toContain(OLD[0]);
      expect(files()).toEqual([OLD[0], ...newest().filter(name => name !== OLD[0])]);
      expect(files()).toHaveLength(2);
    });

    it('still reports the backup as successful when pruning fails altogether', async () => {
      seed(OLD);
      await setRetention(1);
      vi.spyOn(app.serverBackups, 'remove').mockRejectedValue(new Error('disk gone'));

      const task = await backUp();

      expect(task.state).toBe('succeeded');
      expect(task.partial).toBeFalsy();
      expect(files()).toHaveLength(4);
    });
  });

  describe('backup before a scheduled restart (DSM-00244)', () => {
    const tasks = () => app.taskRegistry.list();
    const run = () => app.serverBackups.backupBeforeRestart(serverId);

    it('writes a full backup listed as "before restart"', async () => {
      await run();

      const [backup] = (await listed()).backups;
      expect(backup.reason).toBe('pre_restart');
      expect(backup.id).toMatch(/Z-pre-restart\.zip$/);
      const archive = await fs.promises.open(path.join(backupDir(), backup.id), 'r');
      const names = (await readZipEntries(archive)).map(entry => entry.name).sort();
      await archive.close();
      expect(names).toEqual([
        'aegis-manifest.json',
        'mpmissions/dayzOffline.chernarusplus/storage_1/players.db',
        'profiles/ExpansionMod/ATM/player.json',
        'serverDZ.cfg',
      ]);
      expect(tasks()).toEqual([
        expect.objectContaining({ kind: 'server_backup', state: 'succeeded' }),
      ]);
      expect(audit('scheduledBackupFailed')).toEqual([]);
    });

    it('counts towards N, prunes like a manual backup and can be deleted', async () => {
      seed([...OLD, ...SAFETY]);
      await setRetention(2);

      await run();

      const added = files().filter(name => name.endsWith('-pre-restart.zip'));
      expect(files()).toEqual([...added, OLD[2], ...SAFETY].sort());
      await expect(app.serverBackups.remove(serverId, added)).resolves.toBe(1);
    });

    const expectFailure = (code: string) => {
      expect(tasks()).toEqual([
        expect.objectContaining({ kind: 'server_backup', state: 'failed', errorCode: code }),
      ]);
      expect(audit('scheduledBackupFailed')).toEqual([
        expect.objectContaining({ actor_type: 'system', server_id: serverId }),
      ]);
      expect(String(audit('scheduledBackupFailed')[0].details)).toContain(code);
    };

    it('reports a backup that fails, listing no partial archive', async () => {
      fs.rmSync(path.join(install, 'profiles'), { recursive: true });

      await expect(run()).resolves.toBeUndefined();

      expectFailure('SERVER_BACKUP_FILE_UNREADABLE');
      expect(files()).toEqual([]);
    });

    it('reports a full disk', async () => {
      const service = new ServerBackupService({
        db: db.db,
        taskRegistry: app.taskRegistry,
        backupRootDir: path.join(root, 'data', 'backups', 'servers'),
        a2sQuery: noAnswer,
        configSync: { recordExternalChange: () => undefined },
        audit: app.auditLog,
        logger: app.log,
        freeBytes: async () => 0,
      });

      await service.backupBeforeRestart(serverId);

      expectFailure('SERVER_BACKUP_NO_SPACE');
      expect(files()).toEqual([]);
    });

    it('reports a backup that cannot start as a failed task too', async () => {
      db.db
        .insert(servers)
        .values({
          ...(db.db.select().from(servers).all()[0] as typeof servers.$inferSelect),
          id: '33333333-3333-4333-8333-333333333333',
          name: 'Sibling',
          status: 'running',
          isDefault: false,
        })
        .run();

      await expect(run()).resolves.toBeUndefined();

      expectFailure('SERVER_BACKUP_NOT_STOPPED');
      expect(files()).toEqual([]);
    });

    it('records no failure when the operator cancels it', async () => {
      const start = app.taskRegistry.startBackupTask.bind(app.taskRegistry);
      let cancelled = false;
      vi.spyOn(app.taskRegistry, 'startBackupTask').mockImplementation(input => {
        const task = start(input);
        cancelled = app.taskRegistry.cancel(task.id);
        return task;
      });

      await run();

      expect(cancelled).toBe(true);
      expect(tasks()[0].state).toBe('cancelled');
      expect(audit('scheduledBackupFailed')).toEqual([]);
      expect(files()).toEqual([]);
    });

    it('cannot wait for a task that does not exist', async () => {
      await expect(app.taskRegistry.whenFinished('nope')).rejects.toThrow('Unknown task');
    });

    it('never rejects, also for an unknown server or a broken audit log', async () => {
      await expect(app.serverBackups.backupBeforeRestart('nobody')).resolves.toBeUndefined();
      expect(tasks()).toEqual([]);
      fs.rmSync(path.join(install, 'profiles'), { recursive: true });
      vi.spyOn(app.auditLog, 'record').mockImplementation(() => {
        throw new Error('database is locked');
      });

      await expect(run()).resolves.toBeUndefined();
    });

    /** What the lifecycle runs once the server of a scheduled restart has stopped. */
    const scheduledStop = () => {
      const schedule = db.db
        .select()
        .from(serverRestartSchedules)
        .where(eq(serverRestartSchedules.serverId, serverId))
        .all()[0];
      db.db.update(serverRestartSchedules).set({ backupBefore: true }).run();
      db.db
        .update(servers)
        .set({ restartScheduleId: schedule.id })
        .where(eq(servers.id, serverId))
        .run();
      const lifecycle = app.lifecycle as unknown as {
        restartAfterStop(id: string): Promise<void>;
      };
      return lifecycle.restartAfterStop(serverId);
    };
    const row = () => db.db.select().from(servers).where(eq(servers.id, serverId)).get();

    it('is what a scheduled restart of the application takes', async () => {
      await scheduledStop();

      expect((await listed()).backups.map(backup => backup.reason)).toEqual(['pre_restart']);
    });

    describe('while the start is owed', () => {
      const post = (target: string, id = serverId, payload: object = {}) =>
        app.inject({
          method: 'POST',
          url: `/api/v1/servers/${id}/${target}`,
          headers,
          payload,
        });
      const session = { sessionToken: '44444444-4444-4444-8444-444444444444' };
      const lock = () => post('config/server-dz/lock', serverId, session);
      const refusal = (response: { statusCode: number; json: () => { errorCode?: string } }) => [
        response.statusCode,
        response.json().errorCode,
      ];
      const REFUSED = [409, 'SERVER_BACKUP_IN_PROGRESS'];

      /** A scheduled restart held before its backup has taken the file lock. */
      const holdBeforeLock = () => {
        let release: () => void = () => undefined;
        vi.spyOn(app.serverBackups, 'backupBeforeRestart').mockImplementation(
          () => new Promise<void>(resolve => (release = resolve)),
        );
        const start = vi.spyOn(app.lifecycle, 'start').mockResolvedValue({} as never);
        const restart = scheduledStop();
        return {
          start,
          finish: async () => {
            release();
            await restart;
          },
        };
      };

      it.each([
        ['start', 'start', {}],
        ['a restore', `backups/${OLD[0]}/restore`, { confirm: 'CONFIRM_RESTORE' }],
        ['a wipe', 'wipe', { confirm: 'CONFIRM_WIPE' }],
        ['a backup', 'backups', {}],
        [
          'the edit lock',
          'config/server-dz/lock',
          { sessionToken: '44444444-4444-4444-8444-444444444444' },
        ],
      ])('refuses %s before the backup has its lock', async (_case, target, payload) => {
        seed([OLD[0]]);
        const held = holdBeforeLock();
        expect(app.taskRegistry.lockingKind(serverId)).toBeNull();

        const response = await post(target, serverId, payload);

        expect(refusal(response)).toEqual(REFUSED);
        expect(held.start).not.toHaveBeenCalled();
        expect(app.taskRegistry.list()).toEqual([]);
        await held.finish();
      });

      it('starts the server afterwards, the refused edit lock not taken, then free again', async () => {
        const held = holdBeforeLock();
        expect(refusal(await lock())).toEqual(REFUSED);

        await held.finish();

        expect(held.start.mock.calls).toEqual([[serverId, 'restart']]);
        expect((await lock()).statusCode).toBe(200);
      });

      it('leaves other servers alone', async () => {
        const held = holdBeforeLock();

        for (const target of ['config/server-dz/lock', 'start', 'backups']) {
          expect((await post(target, otherId, session)).json().errorCode).not.toBe(
            'SERVER_BACKUP_IN_PROGRESS',
          );
        }

        await held.finish();
      });

      it('still accepts what changes no server file', async () => {
        const held = holdBeforeLock();

        expect((await setRetention(3)).statusCode).toBe(200);
        expect((await post('config/server-dz/lock/release')).json().errorCode).not.toBe(
          'SERVER_BACKUP_IN_PROGRESS',
        );

        await held.finish();
      });
    });

    it('leaves the start owed when Aegis closes while it runs', async () => {
      const restart = scheduledStop();

      await app.close();
      await restart;

      expect(row()).toMatchObject({ status: 'stopped', restartRequested: true });
      expect(files()).toEqual([]);
      await build();
    });
  });
});
