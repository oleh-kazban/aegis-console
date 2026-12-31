import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  apiErrorResponseSchema,
  type BackgroundTaskDto,
  serverBackupListResponseSchema,
  taskAcceptedResponseSchema,
} from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { readZipEntries } from '../services/archive/zip-reader';
import { verifyBackupArchive, writeBackupArchive } from '../services/backups/backup-archive';
import { findChangedFile, scanBackupSources } from '../services/backups/backup-sources';
import { ServerBackupService } from '../services/backups/server-backup.service';
import { A2sQueryError } from '../services/query/a2s-info';
import type { TaskRunContext } from '../services/tasks/task-registry.service';

const noAnswer = () => Promise.reject(new A2sQueryError('TIMEOUT', 'no answer'));
/** A task body that stays running until `release` is called. */
function blocker() {
  let done: () => void = () => undefined;
  return {
    hold: () => new Promise<void>(resolve => (done = resolve)),
    release: () => done(),
  };
}
const step = () => ({ signal: new AbortController().signal, onBytes: () => undefined });

/** File links need a privilege on Windows. */
const canLinkFiles = (() => {
  const probe = path.join(os.tmpdir(), `aegis-link-probe-${process.pid}`);
  try {
    fs.symlinkSync(os.tmpdir(), probe, 'file');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
})();

describe('Server backups', { timeout: 30_000 }, () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let root: string;
  let install: string;
  let serverId: string;
  let headers: { authorization: string };
  let answers: boolean;

  const write = (relative: string, content = relative): void => {
    const target = path.join(install, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const server = () => {
    const row = db.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!row) throw new Error('server missing');
    return row;
  };
  const backupDir = () => path.join(root, 'data', 'backups', 'servers', serverId);
  const url = () => `/api/v1/servers/${serverId}/backups`;
  const start = () => app.inject({ method: 'POST', url: url(), headers });

  const finished = (task: BackgroundTaskDto) =>
    vi.waitFor(
      () => {
        const current = app.taskRegistry.get(task.id);
        if (!current || current.state === 'running') throw new Error('still running');
        return current;
      },
      // A real archive on a loaded machine.
      { timeout: 15_000 },
    );
  const backUp = async () =>
    finished(taskAcceptedResponseSchema.parse((await start()).json()).task);

  beforeEach(async () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-backup-')));
    install = path.join(root, 'server');
    write(
      'serverDZ.cfg',
      'class Missions { class DayZ { template="dayzOffline.chernarusplus"; }; };',
    );
    write('ban.txt');
    write('mpmissions/dayzOffline.chernarusplus/db/types.xml', '<types/>');
    write('mpmissions/dayzOffline.chernarusplus/storage_1/players.db');
    write('mpmissions/dayzOffline.chernarusplus/storage_1/backup/000/dynamic.bin');
    write('profiles/ExpansionMod/ATM/player.json');
    write('profiles/ExpansionMod/Logs/expansion.log');
    write('profiles/BattlEye/BEServer_x64.cfg');
    write('profiles/DayZServer.RPT');
    write('profiles/DayZServer.ADM');
    write('profiles/crash.mdmp');
    write('addons/heavy.pbo');

    answers = false;
    db = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: path.join(root, 'data'),
      }),
      db,
      skipLifecycleReconcile: true,
      a2sQuery: () => (answers ? Promise.resolve({} as never) : noAnswer()),
    });
    await app.ready();
    headers = {
      authorization: `Bearer ${signSession(app, { sub: 'a', role: 'admin' }).accessToken}`,
    };

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/servers',
      headers,
      payload: {
        name: 'Chernarus',
        installPath: install,
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
      },
    });
    serverId = created.json().id;
  });

  afterEach(async () => {
    await app.close();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('backs up mission, profiles and configuration without logs, and lists it', async () => {
    expect((await backUp()).state).toBe('succeeded');

    const list = serverBackupListResponseSchema.parse(
      (await app.inject({ method: 'GET', url: url(), headers })).json(),
    );
    const archive = await fs.promises.open(path.join(backupDir(), list.backups[0].id), 'r');
    const names = (await readZipEntries(archive)).map(entry => entry.name).sort();
    await archive.close();

    expect(names).toEqual([
      'aegis-manifest.json',
      'ban.txt',
      'mpmissions/dayzOffline.chernarusplus/db/types.xml',
      'mpmissions/dayzOffline.chernarusplus/storage_1/backup/000/dynamic.bin',
      'mpmissions/dayzOffline.chernarusplus/storage_1/players.db',
      'profiles/BattlEye/BEServer_x64.cfg',
      'profiles/ExpansionMod/ATM/player.json',
      'serverDZ.cfg',
    ]);
    expect(list.backups).toEqual([expect.objectContaining({ fileCount: 7 })]);
    expect(fs.readdirSync(backupDir())).toEqual([list.backups[0].id]);
  });

  it('refuses a server that is running or answers its query port', async () => {
    db.db.update(servers).set({ status: 'running' }).run();
    const running = await start();
    db.db.update(servers).set({ status: 'stopped' }).run();
    answers = true;
    const answering = await start();

    for (const response of [running, answering]) {
      expect(response.statusCode).toBe(409);
      expect(apiErrorResponseSchema.parse(response.json()).errorCode).toBe(
        'SERVER_BACKUP_NOT_STOPPED',
      );
    }
  });

  it('refuses writes to the server while it is backed up, then allows them', async () => {
    const { hold, release } = blocker();
    const task = app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId,
      lockedServerIds: [serverId],
      label: 'Backup',
      run: hold,
    });

    const writes = [
      ['POST', 'start'],
      ['POST', 'backups'],
      ['PUT', 'config/server-dz'],
      ['POST', 'update'],
      ['POST', 'mods/download-batch'],
      ['POST', 'bans'],
      ['POST', 'whitelist'],
    ] as const;
    for (const [method, target] of writes) {
      const response = await app.inject({
        method,
        url: `/api/v1/servers/${serverId}/${target}`,
        headers,
        payload: {},
      });
      expect([target, response.json().errorCode]).toEqual([target, 'SERVER_BACKUP_IN_PROGRESS']);
    }
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${serverId}`,
      headers,
    });
    expect(removed.statusCode).toBe(409);
    expect(() =>
      app.taskRegistry.startSteamCmdTask({
        kind: 'server_update',
        serverId,
        label: 'Update',
        run: async () => undefined,
      }),
    ).toThrow(expect.objectContaining({ errorCode: 'SERVER_BACKUP_IN_PROGRESS' }));

    await Promise.resolve();
    release();
    await finished(task);
    expect(app.taskRegistry.lockingKind(serverId)).toBeNull();
  });

  it('fails and leaves nothing when the server files do not fit or the disk is full', async () => {
    const tooLarge = await finished(await serviceWith({ maxBytes: 10 }).create(server()));
    const noSpace = await finished(
      await serviceWith({ freeBytes: async () => 0 }).create(server()),
    );

    expect(tooLarge.errorCode).toBe('SERVER_BACKUP_TOO_LARGE');
    expect(noSpace.errorCode).toBe('SERVER_BACKUP_NO_SPACE');
    expect(fs.readdirSync(backupDir())).toEqual([]);
  });

  const serviceWith = (extra: object = {}) =>
    new ServerBackupService({
      db: db.db,
      taskRegistry: app.taskRegistry,
      backupRootDir: path.join(root, 'data', 'backups', 'servers'),
      a2sQuery: noAnswer,
      configSync: { recordExternalChange: () => undefined },
      audit: app.auditLog,
      logger: app.log,
      ...extra,
    });

  it('fails a backup when a file appears while it runs', async () => {
    // The free space check runs between the first scan and the last.
    const freeBytes = async () => {
      write('profiles/late.json');
      return Number.MAX_SAFE_INTEGER;
    };

    const task = await finished(await serviceWith({ freeBytes }).create(server()));

    expect(task.errorCode).toBe('SERVER_BACKUP_FILES_CHANGED');
    expect(fs.readdirSync(backupDir())).toEqual([]);
  });

  it('refuses a second backup, a busy SteamCMD task and a server removed meanwhile', async () => {
    const service = serviceWith();
    const { hold, release } = blocker();

    const steamCmd = app.taskRegistry.startSteamCmdTask({
      kind: 'server_update',
      serverId,
      label: 'Update',
      run: hold,
    });
    await expect(service.create(server())).rejects.toMatchObject({
      errorCode: 'TASK_CONCURRENCY_CONFLICT',
    });
    await Promise.resolve();
    release();
    await finished(steamCmd);

    const first = app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId,
      lockedServerIds: [serverId],
      label: 'Backup',
      run: hold,
    });
    await expect(service.create(server())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_IN_PROGRESS',
    });
    await Promise.resolve();
    release();
    await finished(first);

    const row = server();
    const removing = serviceWith({
      configSync: { recordExternalChange: () => db.db.delete(servers).run() },
    });
    await expect(removing.create(row)).rejects.toMatchObject({ errorCode: 'SERVER_NOT_FOUND' });
  });

  it('lists nothing without a folder, marks a damaged archive and reports a broken folder', async () => {
    const service = serviceWith();
    await expect(service.list(serverId)).resolves.toEqual([]);

    fs.mkdirSync(backupDir(), { recursive: true });
    fs.writeFileSync(path.join(backupDir(), 'backup-20261223-101500-123Z.zip'), 'damaged');
    await expect(service.list(serverId)).resolves.toEqual([
      expect.objectContaining({ createdAt: '2026-12-23T10:15:00.123Z', fileCount: null }),
    ]);

    fs.rmSync(backupDir(), { recursive: true });
    fs.writeFileSync(backupDir(), 'a file where the folder belongs');
    await expect(service.list(serverId)).rejects.toThrow();
    const warn = vi.fn();
    await serviceWith({ logger: { warn } }).removeLeftovers();
    expect(warn).toHaveBeenCalled();
  });

  it('refuses a missing install folder and a mission outside it', async () => {
    const row = server();

    await expect(
      scanBackupSources({ ...row, installPath: path.join(root, 'gone') }),
    ).rejects.toMatchObject({ errorCode: 'SERVER_BACKUP_FILE_UNREADABLE' });
    await expect(scanBackupSources({ ...row, missionPath: '..' })).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_UNSAFE_LINK',
    });
  });

  it('backs up the mission serverDZ.cfg names, and the recorded one too', async () => {
    write('serverDZ.cfg', 'class Missions { class DayZ { template="dayzOffline.enoch"; }; };');
    write('mpmissions/dayzOffline.enoch/storage_1/players.db');

    const sources = await scanBackupSources(server());

    expect(sources.mission).toBe('mpmissions/dayzOffline.enoch');
    expect(sources.files.map(file => file.name)).toEqual(
      expect.arrayContaining([
        'mpmissions/dayzOffline.enoch/storage_1/players.db',
        'mpmissions/dayzOffline.chernarusplus/storage_1/players.db',
      ]),
    );
    expect(sources.missions).toEqual([
      'mpmissions/dayzOffline.enoch',
      'mpmissions/dayzOffline.chernarusplus',
    ]);
    expect(sources.profiles).toBe('profiles');
  });

  it('archives a mission once, however the record spells it', async () => {
    link(path.join(install, 'mpmissions/dayzOffline.chernarusplus'), 'mpmissions/alias');

    const sources = await scanBackupSources({ ...server(), missionPath: 'mpmissions/alias' });

    expect(sources.missions).toEqual(['mpmissions/dayzOffline.chernarusplus']);
    expect(sources.files.some(file => file.name.startsWith('mpmissions/alias/'))).toBe(false);
  });

  it('answers with the config error when serverDZ.cfg cannot be read', async () => {
    fs.rmSync(path.join(install, 'serverDZ.cfg'));
    fs.mkdirSync(path.join(install, 'serverDZ.cfg'));

    const response = await start();

    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(response.json().errorCode).not.toBe('INTERNAL_SERVER_ERROR');
  });

  it('fails without a mission template or a profiles folder', async () => {
    write('serverDZ.cfg', 'hostname="x";');
    await expect(scanBackupSources(server())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_FILE_UNREADABLE',
    });

    write(
      'serverDZ.cfg',
      'class Missions { class DayZ { template="dayzOffline.chernarusplus"; }; };',
    );
    fs.rmSync(path.join(install, 'profiles'), { recursive: true });
    await expect(scanBackupSources(server())).rejects.toMatchObject({
      params: { path: 'profiles' },
    });
  });

  it('locks and checks every record that shares the install folder', async () => {
    const sibling = { ...server(), id: '33333333-3333-4333-8333-333333333333', name: 'Sibling' };
    db.db
      .insert(servers)
      .values({ ...sibling, status: 'running', isDefault: false })
      .run();
    expect((await start()).json().errorCode).toBe('SERVER_BACKUP_NOT_STOPPED');

    const { hold, release } = blocker();
    const task = app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId,
      lockedServerIds: [serverId],
      label: 'Backup',
      run: hold,
    });
    // The sibling was not among the ids taken at the start.
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${sibling.id}/start`,
      headers,
    });
    expect(response.json().errorCode).toBe('SERVER_BACKUP_IN_PROGRESS');
    await Promise.resolve();
    release();
    await finished(task);
  });

  it('cannot be cancelled once the archive is being published', async () => {
    const { hold, release } = blocker();
    const task = app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId,
      lockedServerIds: [serverId],
      label: 'Backup',
      run: async ctx => {
        ctx.commit();
        await hold();
      },
    });
    await Promise.resolve();

    expect(app.taskRegistry.cancel(task.id)).toBe(false);
    release();
    expect((await finished(task)).state).toBe('succeeded');
  });

  it('removes the partial archive on cancel', async () => {
    const { task } = taskAcceptedResponseSchema.parse((await start()).json());
    app.taskRegistry.cancel(task.id);

    expect((await finished(task)).state).toBe('cancelled');
    expect(fs.existsSync(backupDir()) ? fs.readdirSync(backupDir()) : []).toEqual([]);
  });

  it('removes unfinished archives left by an earlier run', async () => {
    fs.mkdirSync(backupDir(), { recursive: true });
    fs.writeFileSync(path.join(backupDir(), '.backup-x.zip.abc.tmp'), 'half');

    // A new start of Aegis over the same data folder.
    const restarted = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: path.join(root, 'data'),
      }),
      db,
      skipLifecycleReconcile: true,
    });
    await restarted.ready();
    await restarted.close();

    expect(fs.readdirSync(backupDir())).toEqual([]);
  });

  const ids = ['backup-20261223-101500-123Z.zip', 'backup-20261223-101600-123Z.zip'];
  const remove = (body: object) =>
    app.inject({ method: 'POST', url: `${url()}/delete`, headers, payload: body });
  const seed = () => {
    fs.mkdirSync(backupDir(), { recursive: true });
    for (const id of ids) fs.writeFileSync(path.join(backupDir(), id), 'zip');
  };

  it('deletes one or many backups, also while the server runs or is backed up', async () => {
    seed();
    db.db.update(servers).set({ status: 'running' }).run();
    const one = await remove({ ids: [ids[0]] });
    expect(one.json()).toEqual({ deleted: 1 });

    const { hold, release } = blocker();
    const task = app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId,
      lockedServerIds: [serverId],
      label: 'Backup',
      run: hold,
    });
    // One is already gone, the other is named twice.
    const rest = await remove({ ids: [ids[0], ids[1], ids[1]] });
    expect(rest.json()).toEqual({ deleted: 1 });
    expect(fs.readdirSync(backupDir())).toEqual([]);
    await Promise.resolve();
    release();
    await finished(task);
  });

  it('deletes nothing for an id that is not a backup name, and needs an admin', async () => {
    seed();
    for (const body of [{ ids: [] }, { ids: ['../../serverDZ.cfg'] }, {}]) {
      expect((await remove(body)).statusCode).toBe(400);
    }
    await expect(serviceWith().remove(serverId, ['../../serverDZ.cfg'])).resolves.toBe(0);
    const viewer = await app.inject({
      method: 'POST',
      url: `${url()}/delete`,
      headers: {
        authorization: `Bearer ${signSession(app, { sub: 'v', role: 'viewer' as never }).accessToken}`,
      },
      payload: { ids },
    });
    expect([401, 403]).toContain(viewer.statusCode);
    expect(fs.readdirSync(backupDir())).toEqual(ids);
  });

  it('leaves out a backup that disappears while the list is read', async () => {
    fs.mkdirSync(backupDir(), { recursive: true });
    // A link to nothing is listed by the folder and gone for `stat`.
    fs.symlinkSync(path.join(root, 'gone'), path.join(backupDir(), ids[0]), 'junction');

    await expect(serviceWith().list(serverId)).resolves.toEqual([]);
  });

  it('names a backup it could not delete and still deletes the others', async () => {
    seed();
    // A folder under a backup name cannot be unlinked.
    fs.rmSync(path.join(backupDir(), ids[0]));
    fs.mkdirSync(path.join(backupDir(), ids[0]));

    const response = await remove({ ids });

    expect(response.statusCode).toBe(500);
    expect(response.json().errorCode).toBe('SERVER_BACKUP_DELETE_FAILED');
    expect(fs.readdirSync(backupDir())).toEqual([ids[0]]);
  });

  it('lets calls that change no server file through during a backup', async () => {
    const { hold, release } = blocker();
    const task = app.taskRegistry.startBackupTask({
      kind: 'server_backup',
      serverId,
      lockedServerIds: [serverId],
      label: 'Backup',
      run: hold,
    });
    for (const target of [
      'validate-paths',
      'logs/cleanup/preview',
      'config/server-dz/sync',
      'config/server-dz/validate',
      'config/server-dz/lock',
      'config/server-dz/lock/heartbeat',
      'config/server-dz/lock/release',
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/servers/${serverId}/${target}`,
        headers,
        payload: {},
      });
      expect([target, response.json().errorCode]).not.toEqual([
        target,
        'SERVER_BACKUP_IN_PROGRESS',
      ]);
    }
    await Promise.resolve();
    release();
    await finished(task);
  });

  it('probes the query port an edited serverDZ.cfg names', async () => {
    const order: string[] = [];
    const service = serviceWith({
      configSync: { recordExternalChange: () => order.push('record') },
      a2sQuery: () => {
        order.push('probe');
        return noAnswer();
      },
    });

    await finished(await service.create(server()));

    expect(order).toEqual(['record', 'probe']);
  });

  it('closes the cancel window before the archive gets its name', async () => {
    const seen: string[] = [];
    const startBackupTask = app.taskRegistry.startBackupTask.bind(app.taskRegistry);
    vi.spyOn(app.taskRegistry, 'startBackupTask').mockImplementation(input =>
      startBackupTask({
        ...input,
        run: (ctx: TaskRunContext) =>
          input.run({
            ...ctx,
            commit: () => {
              seen.push(...fs.readdirSync(backupDir()));
              ctx.commit();
            },
          }),
      }),
    );

    await backUp();

    expect(seen).toEqual([expect.stringMatching(/\.tmp$/)]);
  });

  // Junctions need no privileges on Windows; elsewhere the same call makes a directory symlink.
  const link = (target: string, at: string) =>
    fs.symlinkSync(target, path.join(install, at), 'junction');

  const nestedLink = (name: string) => ({
    statusCode: 422,
    errorCode: 'SERVER_BACKUP_NESTED_LINK',
    params: { path: name },
  });

  it.each([
    ['the profiles folder', 'profiles/linked'],
    ['the mission folder', 'mpmissions/dayzOffline.chernarusplus/storage_1/linked'],
  ])('refuses a folder link inside %s and names it', async (_case, name) => {
    write('elsewhere/data.bin');
    link(path.join(install, 'elsewhere'), name);

    await expect(scanBackupSources(server())).rejects.toMatchObject(nestedLink(name));
  });

  it('refuses a link that loops back to its own parent', async () => {
    link(path.join(install, 'profiles'), 'profiles/loop');

    await expect(scanBackupSources(server())).rejects.toMatchObject(nestedLink('profiles/loop'));
  });

  it('refuses a link to nothing, also for a safety backup', async () => {
    fs.mkdirSync(path.join(install, 'gone'));
    link(path.join(install, 'gone'), 'profiles/dead');
    fs.rmdirSync(path.join(install, 'gone'));

    for (const options of [{}, { allowMissing: true }]) {
      await expect(scanBackupSources(server(), process.platform, options)).rejects.toMatchObject(
        nestedLink('profiles/dead'),
      );
    }
  });

  it('calls a profiles folder that is a link to nothing unreadable', async () => {
    fs.rmSync(path.join(install, 'profiles'), { recursive: true });
    fs.mkdirSync(path.join(install, 'gone'));
    link(path.join(install, 'gone'), 'profiles');
    fs.rmdirSync(path.join(install, 'gone'));

    await expect(scanBackupSources(server())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_FILE_UNREADABLE',
      params: { path: 'profiles' },
    });
  });

  it('skips a real probe file but refuses a junction with a probe name', async () => {
    write('profiles/.dsm_fs_probe_1.tmp');
    const names = (await scanBackupSources(server())).files.map(file => file.name);
    expect(names.filter(name => name.includes('probe'))).toEqual([]);

    write('elsewhere/data.bin');
    link(path.join(install, 'elsewhere'), 'profiles/.dsm_fs_probe_x');

    await expect(scanBackupSources(server())).rejects.toMatchObject(
      nestedLink('profiles/.dsm_fs_probe_x'),
    );
  });

  it.runIf(canLinkFiles)('refuses a file link inside a source folder', async () => {
    write('elsewhere/data.bin');
    fs.symlinkSync(
      path.join(install, 'elsewhere/data.bin'),
      path.join(install, 'profiles/linked.bin'),
      'file',
    );

    await expect(scanBackupSources(server())).rejects.toMatchObject(
      nestedLink('profiles/linked.bin'),
    );
  });

  it('adds no archive when a backup is refused for a link, and works once it is gone', async () => {
    write('elsewhere/data.bin');
    link(path.join(install, 'elsewhere'), 'profiles/linked');

    expect(await backUp()).toMatchObject({
      state: 'failed',
      errorCode: 'SERVER_BACKUP_NESTED_LINK',
      errorParams: { path: 'profiles/linked' },
    });
    expect(fs.existsSync(backupDir()) ? fs.readdirSync(backupDir()) : []).toEqual([]);

    fs.rmSync(path.join(install, 'profiles/linked'));
    expect((await backUp()).state).toBe('succeeded');
  });

  it('reads a profiles folder that is itself a link, and ignores mod folder links', async () => {
    fs.renameSync(path.join(install, 'profiles'), path.join(install, 'real-profiles'));
    link(path.join(install, 'real-profiles'), 'profiles');
    fs.mkdirSync(path.join(root, 'workshop'));
    link(path.join(root, 'workshop'), '@Mod');

    const names = (await scanBackupSources(server())).files.map(file => file.name);

    expect(names).toContain('profiles/ExpansionMod/ATM/player.json');
    expect(names.filter(name => name.startsWith('@Mod'))).toEqual([]);
  });

  it('refuses a link that leaves the install folder', async () => {
    fs.mkdirSync(path.join(root, 'outside'));
    link(path.join(root, 'outside'), 'mpmissions/dayzOffline.chernarusplus/storage_2');

    await expect(scanBackupSources(server())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_UNSAFE_LINK',
    });
  });

  it('fails when the mission is missing', async () => {
    fs.rmSync(path.join(install, 'mpmissions'), { recursive: true });

    await expect(scanBackupSources(server())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_FILE_UNREADABLE',
    });
  });

  it('leaves out the probe files of a path check', async () => {
    write('profiles/.dsm_fs_probe_1234.tmp');

    const names = (await scanBackupSources(server())).files.map(file => file.name);

    expect(names.filter(name => name.includes('probe'))).toEqual([]);
  });

  it('detects added, removed and changed files', async () => {
    const before = await scanBackupSources(server());
    expect(findChangedFile(before, await scanBackupSources(server()))).toBeNull();

    write('profiles/new.json');
    expect(findChangedFile(before, await scanBackupSources(server()))).toBe('profiles/new.json');
    fs.rmSync(path.join(install, 'profiles/new.json'));
    write('ban.txt', 'a longer list of bans');
    expect(findChangedFile(before, await scanBackupSources(server()))).toBe('ban.txt');
    fs.rmSync(path.join(install, 'ban.txt'));
    expect(findChangedFile(before, await scanBackupSources(server()))).toBe('ban.txt');
  });

  it('rejects a file that changed size and an archive that no longer matches', async () => {
    const sources = await scanBackupSources(server());
    const header = {
      formatVersion: 1,
      serverId,
      serverName: 'Chernarus',
      createdAt: new Date().toISOString(),
    };
    const archive = path.join(root, 'a.zip');
    const manifest = await writeBackupArchive(archive, sources, header, step());
    await expect(verifyBackupArchive(archive, manifest, step())).resolves.toBeUndefined();

    const wrongHash = structuredClone(manifest);
    wrongHash.files[0].sha256 = '0'.repeat(64);
    await expect(verifyBackupArchive(archive, wrongHash, step())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_VERIFY_FAILED',
    });

    const extraFile = structuredClone(manifest);
    extraFile.files.push({ name: 'never-written', size: 1, sha256: '0'.repeat(64) });
    await expect(verifyBackupArchive(archive, extraFile, step())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_VERIFY_FAILED',
    });

    const bytes = fs.readFileSync(archive);
    // Same content, but the CRC an unzip tool checks is wrong (central directory, offset 16).
    const badCrc = Buffer.from(bytes);
    const record = badCrc.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    badCrc.writeUInt32LE((badCrc.readUInt32LE(record + 16) ^ 1) >>> 0, record + 16);
    fs.writeFileSync(path.join(root, 'crc.zip'), badCrc);
    await expect(
      verifyBackupArchive(path.join(root, 'crc.zip'), manifest, step()),
    ).rejects.toMatchObject({ errorCode: 'SERVER_BACKUP_VERIFY_FAILED' });

    fs.writeFileSync(archive, bytes.subarray(0, bytes.length - 10));
    await expect(verifyBackupArchive(archive, manifest, step())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_VERIFY_FAILED',
    });

    fs.rmSync(path.join(install, 'ban.txt'));
    await expect(
      writeBackupArchive(path.join(root, 'c.zip'), sources, header, step()),
    ).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_FILE_UNREADABLE',
      params: { path: 'ban.txt' },
    });

    write('ban.txt', 'grew after the scan');
    await expect(
      writeBackupArchive(path.join(root, 'b.zip'), sources, header, step()),
    ).rejects.toMatchObject({ errorCode: 'SERVER_BACKUP_FILES_CHANGED' });
  });
});
