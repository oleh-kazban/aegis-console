import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type BackgroundTaskDto, taskAcceptedResponseSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { extractRoots, readRestorePlan } from '../services/backups/backup-restore';
import { applySwap, SWAP_DIR, syncDirectory } from '../services/backups/file-swap';
import { ServerBackupService } from '../services/backups/server-backup.service';
import { A2sQueryError } from '../services/query/a2s-info';

// The filesystem is the process boundary: each call passes through unless a test overrides it.
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const wrapped = {
    ...actual,
    rename: vi.fn(actual.rename),
    link: vi.fn(actual.link),
    open: vi.fn(actual.open),
    rm: vi.fn(actual.rm),
    stat: vi.fn(actual.stat),
    realpath: vi.fn(actual.realpath),
    chmod: vi.fn(actual.chmod),
  };
  return { ...wrapped, default: wrapped };
});
const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');

const fault = (code: string) => Object.assign(new Error(code), { code });
const noAnswer = () => Promise.reject(new A2sQueryError('TIMEOUT', 'no answer'));
const resetFs = () => {
  vi.mocked(fsp.rename).mockReset().mockImplementation(actual.rename);
  vi.mocked(fsp.link).mockReset().mockImplementation(actual.link);
  vi.mocked(fsp.open).mockReset().mockImplementation(actual.open);
  vi.mocked(fsp.rm).mockReset().mockImplementation(actual.rm);
  vi.mocked(fsp.stat).mockReset().mockImplementation(actual.stat);
  vi.mocked(fsp.realpath).mockReset().mockImplementation(actual.realpath);
  vi.mocked(fsp.chmod).mockReset().mockImplementation(actual.chmod);
};

describe('file swap on a busy file system', () => {
  let install: string;
  const items = [{ target: 'a.txt', staged: false }];

  beforeEach(() => {
    resetFs();
    install = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-busy-')));
    fs.writeFileSync(path.join(install, 'a.txt'), 'a');
  });
  afterEach(() => fs.rmSync(install, { recursive: true, force: true }));

  /** Fails the first `times` moves of the server file. */
  const locked = (code: string, times: number) => {
    let left = times;
    vi.mocked(fsp.rename).mockImplementation(async (from, to) => {
      if (String(from).endsWith('a.txt') && left-- > 0) throw fault(code);
      await actual.rename(from, to);
    });
  };
  const attempts = () =>
    vi.mocked(fsp.rename).mock.calls.filter(([from]) => String(from).endsWith('a.txt')).length;

  it.each(['EPERM', 'EBUSY', 'EACCES'])('retries a move that fails with %s', async code => {
    locked(code, 3);

    await applySwap(install, items, 's');

    expect(attempts()).toBe(4);
    expect(fs.existsSync(path.join(install, 'a.txt'))).toBe(false);
  });

  it.each([
    ['after three retries', 'EBUSY', 4],
    ['at once for an error that will not pass', 'EXDEV', 1],
  ])('gives up %s and keeps the file', async (_case, code, calls) => {
    locked(code, 99);

    await expect(applySwap(install, items, 's')).rejects.toMatchObject({ rolledBack: true });

    expect(attempts()).toBe(calls);
    expect(fs.readFileSync(path.join(install, 'a.txt'), 'utf8')).toBe('a');
  });

  it('rejects a target that cannot be examined and keeps every file', async () => {
    await expect(
      applySwap(install, [...items, { target: 'b\0/c', staged: false }], 's'),
    ).rejects.toMatchObject({ rolledBack: true });

    expect(fs.readdirSync(install)).toEqual(['a.txt']);
  });

  it('flushes a folder to disk where the platform can open one', async () => {
    const handle = { sync: vi.fn(), close: vi.fn() };
    vi.mocked(fsp.open).mockResolvedValue(handle as never);
    const platform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      await syncDirectory(install);
    } finally {
      Object.defineProperty(process, 'platform', { value: platform });
    }

    expect(handle.sync).toHaveBeenCalled();
    expect(handle.close).toHaveBeenCalled();
  });
});

describe('restore and wipe when a dependency fails', { timeout: 60_000 }, () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let root: string;
  let install: string;
  let serverId: string;
  let headers: { authorization: string };

  const at = (relative: string) => path.join(install, relative);
  const write = (relative: string, content = relative): void => {
    fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
    fs.writeFileSync(at(relative), content);
  };
  const server = () => {
    const row = db.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!row) throw new Error('server missing');
    return row;
  };
  const backupDir = () => path.join(root, 'data', 'backups', 'servers', serverId);
  const finished = (task: BackgroundTaskDto) =>
    vi.waitFor(
      () => {
        const current = app.taskRegistry.get(task.id);
        if (!current || current.state === 'running') throw new Error('still running');
        return current;
      },
      { timeout: 30_000 },
    );
  const post = (tail: string, payload: object = {}) =>
    app.inject({ method: 'POST', url: `/api/v1/servers/${serverId}/${tail}`, headers, payload });
  const backUp = async (): Promise<string> => {
    await finished(taskAcceptedResponseSchema.parse((await post('backups')).json()).task);
    return fs.readdirSync(backupDir())[0] as string;
  };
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
  const restore = async (id: string, deps: object = {}) =>
    finished(await service(deps).restore(server(), id));
  const start = async () => {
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
      authorization: `Bearer ${signSession(app, { sub: 'a', role: 'admin' }).accessToken}`,
    };
  };

  beforeEach(async () => {
    resetFs();
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-fault-')));
    install = path.join(root, 'server');
    write(
      'serverDZ.cfg',
      'class Missions { class DayZ { template="dayzOffline.chernarusplus"; }; };',
    );
    write('mpmissions/dayzOffline.chernarusplus/storage_1/players.db');
    write('profiles/player.json', 'saved');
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
    resetFs();
    await app.close();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('copies the logs, keeping their time, where hard links are not supported', async () => {
    const id = await backUp();
    write('profiles/DayZServer.RPT', 'log');
    const modified = new Date('2026-01-02T03:04:05.000Z');
    fs.utimesSync(at('profiles/DayZServer.RPT'), modified, modified);
    vi.mocked(fsp.link).mockRejectedValue(fault('ENOTSUP'));

    const task = await restore(id);

    expect(task.state).toBe('succeeded');
    expect(fs.readFileSync(at('profiles/DayZServer.RPT'), 'utf8')).toBe('log');
    expect(fs.statSync(at('profiles/DayZServer.RPT')).mtime).toEqual(modified);
  });

  it('fails before the swap when a log cannot be linked for another reason', async () => {
    const id = await backUp();
    write('profiles/DayZServer.RPT', 'log');
    write('profiles/player.json', 'current');
    vi.mocked(fsp.link).mockRejectedValue(fault('EIO'));

    const task = await restore(id);

    expect(task.errorCode).toBe('SERVER_SWAP_FAILED');
    expect(fs.readFileSync(at('profiles/player.json'), 'utf8')).toBe('current');
  });

  it('fails before the swap when the backup has a folder where a log is now', async () => {
    fs.mkdirSync(at('profiles/crash.log'));
    const id = await backUp();
    fs.rmdirSync(at('profiles/crash.log'));
    write('profiles/crash.log', 'log');

    const task = await restore(id);

    expect(task.errorCode).toBe('SERVER_SWAP_FAILED');
    expect(fs.readFileSync(at('profiles/crash.log'), 'utf8')).toBe('log');
  });

  it.each([
    ['a full disk', 'ENOSPC', 'SERVER_BACKUP_NO_SPACE'],
    ['a write error', 'EIO', 'SERVER_SWAP_FAILED'],
  ])('reports %s while unpacking and removes what was unpacked', async (_case, code, errorCode) => {
    const id = await backUp();
    write('profiles/player.json', 'current');
    vi.mocked(fsp.open).mockImplementation(async (file, flags, mode) => {
      if (flags === 'wx' && String(file).includes(SWAP_DIR)) throw fault(code);
      return actual.open(file, flags, mode);
    });

    const task = await restore(id);

    expect(task.errorCode).toBe(errorCode);
    expect(fs.existsSync(at(SWAP_DIR))).toBe(false);
    expect(fs.readFileSync(at('profiles/player.json'), 'utf8')).toBe('current');
    expect(fs.readdirSync(backupDir())).toEqual([id]);
  });

  it('still reports the cause when the unpacked files cannot be removed', async () => {
    const id = await backUp();
    vi.mocked(fsp.rm).mockRejectedValue(fault('EPERM'));
    const warn = vi.fn();

    const task = await restore(id, { maxBytes: 1, logger: { warn } });

    expect(task.errorCode).toBe('SERVER_BACKUP_TOO_LARGE');
    expect(warn).toHaveBeenCalled();
  });

  it('succeeds when only recording the restored settings fails', async () => {
    const id = await backUp();
    const warn = vi.fn();
    let calls = 0;
    const configSync = {
      recordExternalChange: () => {
        // The first call is the check before the task.
        if (calls++ > 0) throw new Error('database busy');
      },
    };

    const task = await restore(id, { configSync, logger: { warn } });

    expect(task.state).toBe('succeeded');
    expect(warn).toHaveBeenCalled();
  });

  it('starts despite an unreadable journal and keeps that server blocked', async () => {
    write(`${SWAP_DIR}/journal.json`, 'damaged');
    await app.close();

    await start();

    const response = await post('start');
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      errorCode: 'SERVER_SWAP_INCOMPLETE',
      params: { name: 'Chernarus', backup: '-' },
    });
    expect(fs.existsSync(at(SWAP_DIR))).toBe(true);
  });

  /** Every file under the profiles folder and the config, with its content. */
  const files = () =>
    Object.fromEntries(
      ['serverDZ.cfg', ...fs.readdirSync(at('profiles'), { recursive: true }).map(String)]
        .map(name => (name === 'serverDZ.cfg' ? name : `profiles/${name}`))
        .filter(name => fs.statSync(at(name)).isFile())
        .map(name => [name, fs.readFileSync(at(name), 'utf8')]),
    );
  const cancelRestore = () => {
    const task = app.taskRegistry.list().find(item => item.kind === 'server_restore');
    expect(task && app.taskRegistry.cancel(task.id)).toBe(true);
  };

  it.each([
    [
      'while the safety backup gets its name',
      () =>
        vi.mocked(fsp.rename).mockImplementation(async (from, to) => {
          if (String(to).endsWith('-pre-restore.zip')) cancelRestore();
          await actual.rename(from, to);
        }),
    ],
    [
      'while the logs are carried over',
      () =>
        vi.mocked(fsp.link).mockImplementation(async (from, to) => {
          cancelRestore();
          await actual.link(from, to);
        }),
    ],
  ])('cancels cleanly %s, and leaves the server usable', async (_case, arrange) => {
    const id = await backUp();
    write('profiles/player.json', 'current');
    write('profiles/DayZServer.RPT', 'log');
    const before = files();
    arrange();

    const task = await restore(id);

    expect(task.state).toBe('cancelled');
    expect(files()).toEqual(before);
    expect(fs.existsSync(at(SWAP_DIR))).toBe(false);
    resetFs();
    expect((await restore(id)).state).toBe('succeeded');
  });

  it('releases the chosen backup when the install folder cannot be resolved', async () => {
    const id = await backUp();
    let calls = 0;
    vi.mocked(fsp.realpath).mockImplementation((async (target: string) => {
      // The first call checks the backup before the task; the second starts the task.
      if (target === install && ++calls === 2) throw fault('EIO');
      return actual.realpath(target);
    }) as typeof fsp.realpath);
    const running = service();

    const task = await finished(await running.restore(server(), id));

    expect(task.errorCode).toBe('SERVER_BACKUP_FILE_UNREADABLE');
    await expect(running.remove(serverId, [id])).resolves.toBe(1);
  });

  it('warns when the swap folder of a finished restore cannot be removed', async () => {
    const id = await backUp();
    write('profiles/player.json', 'current');
    vi.mocked(fsp.rm).mockImplementation(async (target, options) => {
      if (String(target).endsWith(SWAP_DIR)) throw fault('EPERM');
      await actual.rm(target, options);
    });
    const warn = vi.fn();

    const task = await restore(id, { logger: { warn } });

    expect(task.state).toBe('succeeded');
    expect(fs.readFileSync(at('profiles/player.json'), 'utf8')).toBe('saved');
    expect(warn).toHaveBeenCalledWith(
      { err: expect.objectContaining({ code: 'EPERM' }) },
      expect.stringContaining('stays blocked'),
    );
  });

  it('names the server file, relative to the install folder, that could not be unpacked', async () => {
    const id = await backUp();
    vi.mocked(fsp.open).mockImplementation(async (file, flags, mode) => {
      if (flags === 'wx' && String(file).endsWith('player.json')) {
        throw Object.assign(fault('EIO'), { path: String(file) });
      }
      return actual.open(file, flags, mode);
    });

    const task = await restore(id);

    expect(task.errorParams).toEqual({ path: 'profiles/player.json' });
  });

  it('names only the backup file when the archive itself cannot be read', async () => {
    const id = await backUp();
    vi.mocked(fsp.open).mockImplementation(async (file, flags, mode) => {
      if (flags === 'wx' && String(file).includes(SWAP_DIR)) {
        throw Object.assign(fault('EIO'), { path: path.join(backupDir(), id) });
      }
      return actual.open(file, flags, mode);
    });

    const task = await restore(id);

    expect(task.errorParams).toEqual({ path: id });
  });

  describe('file modes outside Windows', () => {
    const CFG = 'profiles/BattlEye/BEServer_x64.cfg';

    /** Unpacks a backup as on Linux, where the files now on disk have `current` modes. */
    const unpackedModes = async (current: Record<string, number>) => {
      const id = await backUp();
      const plan = await readRestorePlan(path.join(backupDir(), id), server());
      vi.mocked(fsp.stat).mockImplementation((async (target: string) => {
        const mode = current[path.relative(install, target).split(path.sep).join('/')];
        if (mode === undefined) throw fault('ENOENT');
        return { mode: 0o100000 | mode };
      }) as typeof fsp.stat);
      const modes: Record<string, number> = {};
      vi.mocked(fsp.chmod).mockImplementation(async (target, mode) => {
        const staged = path.relative(path.join(install, SWAP_DIR, 'new'), String(target));
        const [index, ...rest] = staged.split(path.sep);
        const name = [plan.roots[Number(index)]?.target, ...rest].join('/');
        modes[name] = Number(mode);
      });
      const platform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'linux' });
      try {
        await extractRoots(plan, install, new AbortController().signal, () => undefined);
      } finally {
        Object.defineProperty(process, 'platform', { value: platform });
      }
      return modes;
    };

    beforeEach(() => write(CFG, 'RConPassword x'));

    it('never makes a BattlEye config wider than 0600, and keeps other modes', async () => {
      const modes = await unpackedModes({
        [CFG]: 0o644,
        'serverDZ.cfg': 0o640,
        'profiles/player.json': 0o664,
      });

      expect(modes).toMatchObject({
        [CFG]: 0o600,
        'serverDZ.cfg': 0o640,
        'profiles/player.json': 0o664,
      });
    });

    it('keeps a narrower BattlEye mode', async () => {
      expect((await unpackedModes({ [CFG]: 0o400 }))[CFG]).toBe(0o400);
    });

    it('writes a missing BattlEye config and serverDZ.cfg as 0600', async () => {
      expect(await unpackedModes({})).toEqual({ [CFG]: 0o600, 'serverDZ.cfg': 0o600 });
    });
  });

  it.each([
    [
      'the mission is a file',
      () => {
        fs.rmSync(at('mpmissions/dayzOffline.chernarusplus'), { recursive: true });
        write('mpmissions/dayzOffline.chernarusplus');
      },
    ],
    [
      'the template leaves mpmissions',
      () => write('serverDZ.cfg', 'class Missions { class DayZ { template=".."; }; };'),
    ],
    [
      'the template is no folder name',
      () => write('serverDZ.cfg', 'class Missions { class DayZ { template="dayz."; }; };'),
    ],
    ['the install folder is gone', () => fs.rmSync(install, { recursive: true })],
  ])('refuses a wipe when %s', async (_case, damage) => {
    damage();

    await expect(service().wipe(server())).rejects.toMatchObject({
      errorCode: 'SERVER_BACKUP_FILE_UNREADABLE',
    });
    expect(app.taskRegistry.list()).toEqual([]);
  });
});
