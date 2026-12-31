import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { rename } from 'node:fs/promises';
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
import { SWAP_DIR, type SwapOps } from '../services/backups/file-swap';
import { ServerBackupService } from '../services/backups/server-backup.service';
import { A2sQueryError } from '../services/query/a2s-info';

const noAnswer = () => Promise.reject(new A2sQueryError('TIMEOUT', 'no answer'));
const MISSION = 'mpmissions/dayzOffline.chernarusplus';
const STORAGE = `${MISSION}/storage_1/players.db`;
const CONFIG =
  'hostname="Before";\nclass Missions { class DayZ { template="dayzOffline.chernarusplus"; }; };';
const UNKNOWN_BACKUP = 'backup-20200101-000000-000Z.zip';

describe('Server restore and wipe', { timeout: 60_000 }, () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let root: string;
  let install: string;
  let serverId: string;
  let headers: { authorization: string };
  let answers: boolean;

  const at = (relative: string) => path.join(install, relative);
  const write = (relative: string, content = relative): void => {
    fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
    fs.writeFileSync(at(relative), content);
  };
  const remove = (relative: string) => fs.rmSync(at(relative), { recursive: true, force: true });
  /** Every file and empty folder of the install folder, with the file contents. */
  const tree = (dir = install, prefix = ''): Record<string, string> =>
    Object.fromEntries(
      fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        const name = `${prefix}${entry.name}`;
        if (entry.isFile()) return [[name, fs.readFileSync(full, 'utf8')]];
        const inner = Object.entries(tree(full, `${name}/`));
        return inner.length > 0 ? inner : [[`${name}/`, '']];
      }),
    );
  const server = () => {
    const row = db.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!row) throw new Error('server missing');
    return row;
  };
  const backupDir = () => path.join(root, 'data', 'backups', 'servers', serverId);
  const backups = () =>
    fs.existsSync(backupDir())
      ? fs.readdirSync(backupDir()).sort((a, b) => a.localeCompare(b))
      : [];
  const url = (tail: string) => `/api/v1/servers/${serverId}/${tail}`;
  const post = (tail: string, payload: object = {}) =>
    app.inject({ method: 'POST', url: url(tail), headers, payload });
  const restore = (id: string) => post(`backups/${id}/restore`, { confirm: 'CONFIRM_RESTORE' });
  const wipe = () => post('wipe', { confirm: 'CONFIRM_WIPE' });

  const finished = (task: BackgroundTaskDto) =>
    vi.waitFor(
      () => {
        const current = app.taskRegistry.get(task.id);
        if (!current || current.state === 'running') throw new Error('still running');
        return current;
      },
      { timeout: 30_000 },
    );
  const run = async (response: { statusCode: number; json: () => unknown }) => {
    expect([response.statusCode, response.json()]).toEqual([202, expect.anything()]);
    return finished(taskAcceptedResponseSchema.parse(response.json()).task);
  };
  const backUp = async (): Promise<string> => {
    const before = backups();
    expect((await run(await post('backups'))).state).toBe('succeeded');
    return backups().find(name => !before.includes(name)) as string;
  };
  const errorOf = (response: { json: () => unknown }) =>
    apiErrorResponseSchema.parse(response.json()).errorCode;

  const service = (extra: object = {}) =>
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

  /** A rename that waits for `release` before its first move. */
  const held = () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(resolve => (release = resolve));
    const ops: SwapOps = {
      rename: async (from, to) => {
        await gate;
        await rename(from, to);
      },
    };
    return { ops, release };
  };

  const start = async () => {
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
  };

  beforeEach(async () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-restore-')));
    install = path.join(root, 'server');
    write('serverDZ.cfg', CONFIG);
    write('ban.txt', 'old-ban');
    write(`${MISSION}/db/types.xml`, '<types/>');
    write(STORAGE, 'world');
    write(`${MISSION}/storage_1/backup/000/dynamic.bin`);
    fs.mkdirSync(at(`${MISSION}/empty`));
    write('profiles/ExpansionMod/ATM/player.json', 'money');
    write('profiles/BattlEye/BEServer_x64.cfg', 'RConPassword hunter2');
    write('profiles/DayZServer.RPT', 'log');
    write('addons/heavy.pbo');
    write('keys/dayz.bikey');

    answers = false;
    db = initDatabase({ dbPath: ':memory:' });
    await start();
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
    vi.restoreAllMocks();
    await app.close();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const change = () => {
    write('serverDZ.cfg', CONFIG.replace('Before', 'After'));
    remove('ban.txt');
    write('whitelist.txt', 'added');
    write(`${MISSION}/db/types.xml`, '<changed/>');
    write(`${MISSION}/db/extra.xml`);
    remove(`${MISSION}/empty`);
    remove(`${MISSION}/storage_1`);
    write('profiles/ExpansionMod/ATM/player.json', 'broke');
    write('profiles/added.json');
    write('profiles/DayZServer.RPT', 'newer log');
    write('profiles/ExpansionMod/Logs/new.log', 'newest log');
    write('mpmissions/other/init.c', 'untouched');
    write('addons/new.pbo');
  };

  describe('restore', () => {
    it('puts the files of the backup back and keeps logs, mods and other missions', async () => {
      const before = tree();
      const id = await backUp();
      change();
      const changed = tree();
      const inode = fs.statSync(at('profiles/DayZServer.RPT')).ino;

      const task = await run(await restore(id));

      expect(task).toMatchObject({ state: 'succeeded', kind: 'server_restore' });
      const unchanged = [
        'profiles/DayZServer.RPT',
        'profiles/ExpansionMod/Logs/new.log',
        'mpmissions/other/init.c',
        'addons/new.pbo',
      ];
      expect(tree()).toEqual({
        ...before,
        ...Object.fromEntries(unchanged.map(name => [name, changed[name]])),
      });
      expect(fs.statSync(at('profiles/DayZServer.RPT')).ino).toBe(inode);
      expect(fs.existsSync(at(SWAP_DIR))).toBe(false);
      expect(JSON.stringify(app.taskRegistry.list())).not.toContain('hunter2');
    });

    it('also backs up a mission of the chosen backup that is no longer current', async () => {
      const id = await backUp();
      write('serverDZ.cfg', CONFIG.replace('dayzOffline.chernarusplus', 'dayzOffline.enoch'));
      write('mpmissions/dayzOffline.enoch/init.c');
      db.db.update(servers).set({ missionPath: 'mpmissions/dayzOffline.enoch' }).run();
      write(STORAGE, 'newer world');

      await run(await restore(id));
      const safety = backups().find(name => name.endsWith('-pre-restore.zip')) as string;
      expect(fs.readFileSync(at(STORAGE), 'utf8')).toBe('world');
      await run(await restore(safety));

      expect(fs.readFileSync(at(STORAGE), 'utf8')).toBe('newer world');
    });

    it('restores into a linked folder inside the install folder and keeps the link', async () => {
      fs.renameSync(at('profiles'), at('real-profiles'));
      fs.symlinkSync(at('real-profiles'), at('profiles'), 'junction');
      const id = await backUp();
      write('profiles/ExpansionMod/ATM/player.json', 'broke');

      expect((await run(await restore(id))).state).toBe('succeeded');

      expect(fs.lstatSync(at('profiles')).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(at('real-profiles/ExpansionMod/ATM/player.json'), 'utf8')).toBe(
        'money',
      );
    });

    it('takes a safety backup of the current files first, listed as before restore', async () => {
      const id = await backUp();
      change();
      const changed = tree();

      await run(await restore(id));

      const list = serverBackupListResponseSchema.parse(
        (await app.inject({ method: 'GET', url: url('backups'), headers })).json(),
      ).backups;
      expect(list.map(item => item.reason)).toEqual(['pre_restore', 'manual']);
      // Restoring the safety backup brings the replaced state back.
      expect((await run(await restore(list[0].id))).state).toBe('succeeded');
      expect(tree()).toEqual(changed);
    });

    it('reports the phases in order and records the mission of the restored config', async () => {
      const id = await backUp();
      write('serverDZ.cfg', CONFIG.replace('dayzOffline.chernarusplus', 'dayzOffline.enoch'));
      write('mpmissions/dayzOffline.enoch/init.c');
      db.db.update(servers).set({ missionPath: 'mpmissions/dayzOffline.enoch' }).run();
      const phases: string[] = [];
      const broadcast = app.sseHub.broadcast.bind(app.sseHub);
      vi.spyOn(app.sseHub, 'broadcast').mockImplementation((event, data) => {
        const phase = (data as { task?: BackgroundTaskDto }).task?.progress.phase;
        if (phase && phases.at(-1) !== phase) phases.push(phase);
        return broadcast(event, data);
      });

      await run(await restore(id));

      expect(phases.filter(phase => phase !== 'starting')).toEqual(
        expect.arrayContaining(['unpacking', 'scanning', 'archiving', 'verifying', 'replacing']),
      );
      expect(phases.indexOf('unpacking')).toBeLessThan(phases.indexOf('scanning'));
      expect(phases.indexOf('verifying')).toBeLessThan(phases.indexOf('replacing'));
      expect(server().missionPath).toBe(MISSION);
      const detail = await app.inject({
        method: 'GET',
        url: `/api/v1/servers/${serverId}`,
        headers,
      });
      expect(detail.json().missionPath).toBe(MISSION);
    });

    it.each([
      ['serverDZ.cfg is missing', () => remove('serverDZ.cfg')],
      ['serverDZ.cfg names no mission', () => write('serverDZ.cfg', 'hostname="x";')],
      ['the mission is missing', () => remove('mpmissions')],
      ['the profiles folder is missing', () => remove('profiles')],
    ])('restores when %s, backing up what exists', async (_case, damage) => {
      const before = tree();
      const id = await backUp();
      damage();

      const task = await run(await restore(id));

      expect([task.state, task.message]).toEqual(['succeeded', expect.any(String)]);
      // A log that was removed with its folder stays removed.
      const expected = { ...before };
      if (!fs.existsSync(at('profiles/DayZServer.RPT'))) delete expected['profiles/DayZServer.RPT'];
      expect(tree()).toEqual(expected);
      expect(backups().filter(name => name.endsWith('-pre-restore.zip'))).toHaveLength(1);
    });

    it('leaves a folder the chosen safety backup does not hold as it is', async () => {
      const id = await backUp();
      remove('profiles');
      await run(await restore(id));
      const safety = backups().find(name => name.endsWith('-pre-restore.zip')) as string;

      await run(await restore(safety));

      expect(fs.readFileSync(at('profiles/ExpansionMod/ATM/player.json'), 'utf8')).toBe('money');
    });

    it.each([
      ['does not fit', 'SERVER_BACKUP_TOO_LARGE', { maxBytes: 1 }, () => undefined],
      [
        'finds a link leaving the install folder',
        'SERVER_BACKUP_UNSAFE_LINK',
        {},
        () => {
          fs.mkdirSync(path.join(root, 'outside'));
          fs.symlinkSync(path.join(root, 'outside'), at('profiles/out'), 'junction');
        },
      ],
      [
        'sees a file appear',
        'SERVER_BACKUP_FILES_CHANGED',
        {
          freeBytes: async (dir: string) => {
            if (dir.includes('backups')) write('profiles/late.json');
            return Number.MAX_SAFE_INTEGER;
          },
        },
        () => undefined,
      ],
      [
        'has no disk space',
        'SERVER_BACKUP_NO_SPACE',
        {
          freeBytes: async (dir: string) => (dir.includes('backups') ? 0 : Number.MAX_SAFE_INTEGER),
        },
        () => undefined,
      ],
      [
        'has no room to unpack',
        'SERVER_BACKUP_NO_SPACE',
        { freeBytes: async () => 0 },
        () => undefined,
      ],
    ])('changes no server file when the safety step %s', async (_case, code, deps, prepare) => {
      const id = await backUp();
      change();
      prepare();
      const before = tree();

      const task = await finished(await service(deps).restore(server(), id));

      expect(task).toMatchObject({ state: 'failed', errorCode: code });
      const after = tree();
      delete after['profiles/late.json'];
      expect(after).toEqual(before);
      expect(backups()).toEqual([id]);
    });

    it('carries nothing over and changes nothing when a log cannot be kept', async () => {
      write('profiles/sub', 'a file in the backup');
      const id = await backUp();
      remove('profiles/sub');
      write('profiles/sub/server.log', 'log');
      const before = tree();

      const task = await run(await restore(id));

      expect(task).toMatchObject({
        state: 'failed',
        errorCode: 'SERVER_SWAP_FAILED',
        errorParams: { path: 'profiles/sub/server.log' },
      });
      expect(tree()).toEqual(before);
    });

    it('fails a damaged file while unpacking, without a safety backup or a change', async () => {
      const id = await backUp();
      change();
      const before = tree();
      const zip = path.join(backupDir(), id);
      const bytes = fs.readFileSync(zip);
      const record = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
      bytes.writeUInt32LE((bytes.readUInt32LE(record + 16) ^ 1) >>> 0, record + 16);
      fs.writeFileSync(zip, bytes);

      const task = await run(await restore(id));

      expect(task).toMatchObject({ state: 'failed', errorCode: 'SERVER_BACKUP_DAMAGED' });
      expect(tree()).toEqual(before);
      expect(backups()).toEqual([id]);
    });

    it('refuses an archive that is not a zip before any task', async () => {
      const id = await backUp();
      fs.writeFileSync(path.join(backupDir(), id), 'broken');

      const response = await restore(id);

      expect([response.statusCode, errorOf(response)]).toEqual([422, 'SERVER_BACKUP_DAMAGED']);
      expect(app.taskRegistry.list().filter(task => task.kind === 'server_restore')).toEqual([]);
    });

    it('rolls a failed swap back and names the file', async () => {
      const id = await backUp();
      change();
      const before = tree();
      let calls = 0;
      const ops: SwapOps = {
        rename: async (from, to) => {
          if (calls++ === 3) throw new Error('locked');
          await rename(from, to);
        },
      };

      const task = await finished(await service({ swapOps: ops }).restore(server(), id));

      expect(task).toMatchObject({ state: 'failed', errorCode: 'SERVER_SWAP_FAILED' });
      expect(task.errorParams?.['path']).toEqual(expect.any(String));
      expect(tree()).toEqual(before);
    });

    it('blocks the server after a rollback failure until the next start of Aegis', async () => {
      const id = await backUp();
      change();
      const before = tree();
      let calls = 0;
      const ops: SwapOps = {
        rename: async (from, to) => {
          if (calls++ >= 2) throw new Error('locked');
          await rename(from, to);
        },
      };

      const task = await finished(await service({ swapOps: ops }).restore(server(), id));

      const safety = backups().find(name => name.endsWith('-pre-restore.zip')) as string;
      expect(task).toMatchObject({
        state: 'failed',
        errorCode: 'SERVER_SWAP_INCOMPLETE',
        errorParams: { name: 'Chernarus', backup: safety },
      });
      for (const response of [await post('start'), await restore(id), await wipe()]) {
        expect([response.statusCode, response.json().errorCode, response.json().params]).toEqual([
          409,
          'SERVER_SWAP_INCOMPLETE',
          { name: 'Chernarus', backup: safety },
        ]);
      }
      await expect(app.lifecycle.start(serverId)).rejects.toMatchObject({
        errorCode: 'SERVER_SWAP_INCOMPLETE',
      });
      // The safety backup is needed until the change is finished or undone.
      const removed = await post('backups/delete', { ids: [safety, id] });
      expect([removed.statusCode, errorOf(removed)]).toEqual([409, 'SERVER_BACKUP_IN_USE']);
      expect(backups()).toEqual([safety]);

      await app.close();
      await start();

      expect(tree()).toEqual(before);
      expect((await post('backups/delete', { ids: [safety] })).json()).toEqual({ deleted: 1 });
    });

    it('protects the backups of a running restore, locks the server and refuses a late cancel', async () => {
      const id = await backUp();
      const spare = await backUp();
      change();
      const { ops, release } = held();
      const running = service({ swapOps: ops });
      const task = await running.restore(server(), id);
      await vi.waitFor(
        () => expect(app.taskRegistry.get(task.id)?.progress.phase).toBe('replacing'),
        { timeout: 30_000 },
      );
      const safety = backups().find(name => name.endsWith('-pre-restore.zip')) as string;

      expect(app.taskRegistry.get(task.id)?.progress.percent).toBeNull();
      expect(app.taskRegistry.cancel(task.id)).toBe(false);
      await expect(running.remove(serverId, [id, safety, spare])).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'SERVER_BACKUP_IN_USE',
        params: { name: `${id}, ${safety}` },
      });
      expect(backups()).toEqual([id, safety].sort((a, b) => a.localeCompare(b)));

      const refused = [
        await post('start'),
        await post('backups'),
        await restore(id),
        await wipe(),
        await post('update'),
      ];
      for (const response of refused) {
        expect([response.statusCode, response.json().errorCode, response.json().params]).toEqual([
          409,
          'SERVER_RESTORE_IN_PROGRESS',
          { name: 'Chernarus' },
        ]);
      }
      await expect(app.lifecycle.start(serverId)).rejects.toMatchObject({
        errorCode: 'SERVER_RESTORE_IN_PROGRESS',
      });
      expect(server().status).toBe('stopped');

      release();
      expect((await finished(task)).state).toBe('succeeded');
      await expect(running.remove(serverId, [id, safety])).resolves.toBe(2);
    });

    it('changes nothing when cancelled before the swap', async () => {
      const id = await backUp();
      change();
      const before = tree();
      const { task } = taskAcceptedResponseSchema.parse((await restore(id)).json());

      app.taskRegistry.cancel(task.id);

      expect((await finished(task)).state).toBe('cancelled');
      expect(tree()).toEqual(before);
    });

    it('rejects an unknown backup with 404 and an id that is no file name with 400', async () => {
      const before = tree();

      const unknown = await restore(UNKNOWN_BACKUP);
      const invalid = await restore('..%2F..%2FserverDZ.cfg');

      expect([unknown.statusCode, errorOf(unknown)]).toEqual([404, 'SERVER_BACKUP_NOT_FOUND']);
      expect(invalid.statusCode).toBe(400);
      expect(tree()).toEqual(before);
    });

    it('answers 404 for an id that is no backup name, also from the service', async () => {
      await expect(service().restore(server(), '../x.zip')).rejects.toMatchObject({
        statusCode: 404,
      });
    });
  });

  describe('links', () => {
    const junction = (target: string, relative: string) =>
      fs.symlinkSync(target, at(relative), 'junction');
    const nested = { errorCode: 'SERVER_BACKUP_NESTED_LINK' };

    it.each([
      ['profiles', 'profiles/linked'],
      ['storage', `${MISSION}/storage_1/linked`],
    ])('changes nothing when a restore or wipe meets a link added in %s', async (_case, name) => {
      const id = await backUp();
      write('elsewhere/precious.bin', 'precious');
      junction(at('elsewhere'), name);
      const before = tree();

      for (const action of [() => restore(id), () => wipe()]) {
        const task = await run(await action());

        expect(task).toMatchObject({ state: 'failed', ...nested, errorParams: { path: name } });
        expect(tree()).toEqual(before);
        expect(fs.lstatSync(at(name)).isSymbolicLink()).toBe(true);
        expect(fs.existsSync(at(SWAP_DIR))).toBe(false);
        expect(backups()).toEqual([id]);
      }
      fs.rmSync(at(name));
      expect((await run(await restore(id))).state).toBe('succeeded');
    });

    it('keeps a linked mission folder through a wipe and a restore', async () => {
      fs.renameSync(at(MISSION), at('real-mission'));
      junction(at('real-mission'), MISSION);

      expect((await run(await wipe())).state).toBe('succeeded');
      expect(fs.existsSync(at('real-mission/storage_1'))).toBe(false);
      const safety = backups()[0] as string;
      expect((await run(await restore(safety))).state).toBe('succeeded');

      expect(fs.lstatSync(at(MISSION)).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(at('real-mission/storage_1/players.db'), 'utf8')).toBe('world');
    });

    it('does not turn a folder back into the link it was at backup time', async () => {
      fs.renameSync(at('profiles'), at('real-profiles'));
      junction(at('real-profiles'), 'profiles');
      const id = await backUp();
      fs.rmSync(at('profiles'));
      fs.renameSync(at('real-profiles'), at('profiles'));

      expect((await run(await restore(id))).state).toBe('succeeded');

      expect(fs.lstatSync(at('profiles')).isSymbolicLink()).toBe(false);
      expect(fs.existsSync(at('real-profiles'))).toBe(false);
    });
  });

  describe('wipe', () => {
    beforeEach(() => {
      write(`${MISSION}/storage_2/data.bin`);
      write('mpmissions/other/storage_1/players.db');
    });

    it('deletes every storage folder of the current mission and keeps everything else', async () => {
      const before = tree();

      const task = await run(await wipe());

      expect(task).toMatchObject({ state: 'succeeded', kind: 'server_wipe' });
      expect(tree()).toEqual(
        Object.fromEntries(
          Object.entries(before).filter(([name]) => !name.startsWith(`${MISSION}/storage_`)),
        ),
      );
      const list = serverBackupListResponseSchema.parse(
        (await app.inject({ method: 'GET', url: url('backups'), headers })).json(),
      ).backups;
      expect(list.map(item => item.reason)).toEqual(['pre_wipe']);
      await run(await restore(list[0].id));
      expect(tree()).toEqual(before);
    });

    it('wipes the mission serverDZ.cfg names, not the recorded one', async () => {
      db.db.update(servers).set({ missionPath: 'mpmissions/other' }).run();

      await run(await wipe());

      expect(fs.existsSync(at(STORAGE))).toBe(false);
      expect(fs.existsSync(at('mpmissions/other/storage_1/players.db'))).toBe(true);
    });

    it.each([
      [
        'there is no storage folder',
        'SERVER_WIPE_NOTHING',
        () => {
          remove(`${MISSION}/storage_1`);
          remove(`${MISSION}/storage_2`);
          write(`${MISSION}/storage_notes.txt`);
        },
      ],
      ['serverDZ.cfg is missing', null, () => remove('serverDZ.cfg')],
      ['serverDZ.cfg names no mission', null, () => write('serverDZ.cfg', 'hostname="x";')],
      ['the mission is missing', 'SERVER_BACKUP_FILE_UNREADABLE', () => remove(MISSION)],
      [
        'a storage folder is a link',
        'SERVER_LINKED_FOLDER',
        () => {
          write('elsewhere/keep.bin');
          fs.symlinkSync(at('elsewhere'), at(`${MISSION}/storage_3`), 'junction');
        },
      ],
      [
        'the mission is a link out of the install folder',
        'SERVER_BACKUP_UNSAFE_LINK',
        () => {
          fs.renameSync(at(MISSION), path.join(root, 'outside'));
          fs.symlinkSync(path.join(root, 'outside'), at(MISSION), 'junction');
        },
      ],
    ])('refuses before any backup when %s', async (_case, code, damage) => {
      damage();
      const before = tree();

      const response = await wipe();

      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(errorOf(response)).not.toBe('INTERNAL_SERVER_ERROR');
      if (code) expect(errorOf(response)).toBe(code);
      expect(tree()).toEqual(before);
      expect(backups()).toEqual([]);
      expect(app.taskRegistry.list()).toEqual([]);
    });

    it.each([
      ['does not fit', 'SERVER_BACKUP_TOO_LARGE', { maxBytes: 1 }],
      ['has no disk space', 'SERVER_BACKUP_NO_SPACE', { freeBytes: async () => 0 }],
    ])('deletes nothing when the backup %s', async (_case, code, deps) => {
      const before = tree();

      const task = await finished(await service(deps).wipe(server()));

      expect(task).toMatchObject({ state: 'failed', errorCode: code });
      expect(tree()).toEqual(before);
    });

    it('keeps every storage folder when one cannot be deleted', async () => {
      const before = tree();
      let calls = 0;
      const ops: SwapOps = {
        rename: async (from, to) => {
          if (calls++ === 1) throw new Error('locked');
          await rename(from, to);
        },
      };

      const task = await finished(await service({ swapOps: ops }).wipe(server()));

      expect(task).toMatchObject({ state: 'failed', errorCode: 'SERVER_SWAP_FAILED' });
      expect(tree()).toEqual(before);
    });

    it('cannot be cancelled while deleting, and protects its safety backup', async () => {
      const { ops, release } = held();
      const running = service({ swapOps: ops });
      const task = await running.wipe(server());
      await vi.waitFor(
        () => expect(app.taskRegistry.get(task.id)?.progress.phase).toBe('deleting'),
        { timeout: 30_000 },
      );

      expect(app.taskRegistry.cancel(task.id)).toBe(false);
      await expect(running.remove(serverId, backups())).rejects.toMatchObject({
        errorCode: 'SERVER_BACKUP_IN_USE',
      });
      const refused = await post('backups');
      expect(errorOf(refused)).toBe('SERVER_WIPE_IN_PROGRESS');

      release();
      expect((await finished(task)).state).toBe('succeeded');
      await expect(running.remove(serverId, backups())).resolves.toBe(1);
    });
  });

  describe('refusals', () => {
    const actions = [
      ['restore', () => restore(UNKNOWN_BACKUP)],
      ['wipe', () => wipe()],
    ] as const;

    it.each(actions)('refuses %s while the server runs or answers', async (_name, action) => {
      const before = tree();
      for (const status of ['starting', 'running', 'stopping'] as const) {
        db.db.update(servers).set({ status }).run();
        const response = await action();
        expect([response.statusCode, errorOf(response)]).toEqual([
          409,
          'SERVER_BACKUP_NOT_STOPPED',
        ]);
      }
      db.db.update(servers).set({ status: 'stopped' }).run();
      answers = true;
      expect(errorOf(await action())).toBe('SERVER_BACKUP_NOT_STOPPED');
      expect(tree()).toEqual(before);
      expect(backups()).toEqual([]);
    });

    it.each(actions)('refuses %s when a record on the same folder runs', async (_name, action) => {
      db.db
        .insert(servers)
        .values({
          ...server(),
          id: '33333333-3333-4333-8333-333333333333',
          name: 'Sibling',
          status: 'running',
          isDefault: false,
        })
        .run();

      const response = await action();

      expect(response.json().params).toEqual({ name: 'Sibling' });
      expect(errorOf(response)).toBe('SERVER_BACKUP_NOT_STOPPED');
    });

    it.each([
      ['backups/' + UNKNOWN_BACKUP + '/restore', 'CONFIRM_WIPE'],
      ['wipe', 'CONFIRM_RESTORE'],
    ])('answers 400 to %s without its exact keyword', async (tail, otherKeyword) => {
      const before = tree();
      const keyword = tail === 'wipe' ? 'confirm_wipe' : 'confirm_restore';

      for (const payload of [{}, { confirm: otherKeyword }, { confirm: keyword }]) {
        expect((await post(tail, payload)).statusCode).toBe(400);
      }

      expect(tree()).toEqual(before);
      expect(backups()).toEqual([]);
    });

    it.each([
      ['backups/' + UNKNOWN_BACKUP + '/restore', 'CONFIRM_RESTORE'],
      ['wipe', 'CONFIRM_WIPE'],
    ])('answers 403 to %s from a user who is not an administrator', async (tail, confirm) => {
      const before = tree();
      headers = {
        authorization: `Bearer ${signSession(app, { sub: 'v', role: 'viewer' as never }).accessToken}`,
      };

      const response = await post(tail, { confirm });

      expect([response.statusCode, errorOf(response)]).toEqual([
        403,
        'AUTH_FORBIDDEN_ADMIN_REQUIRED',
      ]);
      expect(tree()).toEqual(before);
    });

    it('answers 404 for an unknown server', async () => {
      serverId = '99999999-9999-4999-a999-999999999999';

      expect(errorOf(await wipe())).toBe('SERVER_NOT_FOUND');
    });
  });
});
