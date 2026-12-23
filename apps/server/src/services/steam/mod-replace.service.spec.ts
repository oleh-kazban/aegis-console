import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BackgroundTaskDto } from '@aegis/api-contracts';
import {
  initDatabase,
  type Server,
  type ServerMod,
  serverMods,
  servers,
  steamSettings,
} from '@aegis/database';

import { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import { ModReplaceService } from './mod-replace.service';
import { ModSyncService } from './mod-sync.service';
import type { SteamHealthService } from './steam-health.service';
import type { SteamRunnerService } from './steam-runner.service';

const SERVER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_SERVER_ID = '00000000-0000-4000-8000-000000000002';
const uuid = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;

const TASK: BackgroundTaskDto = {
  id: '00000000-0000-4000-8000-0000000000aa',
  kind: 'mod_download',
  serverId: SERVER_ID,
  label: 'Download',
  state: 'running',
  progress: { percent: 0, phase: 'downloading' },
  message: null,
  errorCode: null,
  startedAt: '2026-12-23T10:00:00.000Z',
  finishedAt: null,
};

describe('ModReplaceService', () => {
  let tmpDir: string;
  let installPath: string;
  let workshopPath: string;
  let dbInst: ReturnType<typeof initDatabase>;
  let server: Server;
  let taskRegistry: BackgroundTaskRegistry;
  let runnerBusy: boolean;
  let modSync: ModSyncService;
  let logger: { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
  let service: ModReplaceService;
  let downloadBatch: ReturnType<typeof vi.spyOn>;
  let counter: number;
  let fetchMetadata: ReturnType<typeof vi.fn>;
  const FRESH = new Date('2026-12-23T18:23:00Z');
  const STALE = new Date('2026-10-31T19:32:00Z');

  const contentDir = (workshopId: string) =>
    path.join(workshopPath, 'steamapps', 'workshop', 'content', '221100', workshopId);

  const addMod = (
    overrides: Partial<typeof serverMods.$inferInsert> & { folderName: string },
  ): ServerMod => {
    counter += 1;
    const now = new Date();
    return dbInst.db
      .insert(serverMods)
      .values({
        id: uuid(counter),
        serverId: SERVER_ID,
        sourceType: 'workshop',
        loadTarget: 'client_server',
        workshopId: String(1000 + counter),
        name: overrides.folderName.slice(1),
        enabled: true,
        loadOrder: counter,
        createdAt: now,
        updatedAt: now,
        ...overrides,
      })
      .returning()
      .get();
  };

  const realFolder = (name: string) => {
    const dir = path.join(installPath, name);
    fs.mkdirSync(path.join(dir, 'addons'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'addons', 'old.pbo'), 'old-data');
    return dir;
  };

  const content = (mod: ServerMod, keyName = 'k.bikey') => {
    const dir = contentDir(mod.workshopId ?? '');
    fs.mkdirSync(path.join(dir, 'keys'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.cpp'), `publishedid = ${mod.workshopId};\n`);
    fs.writeFileSync(path.join(dir, 'keys', keyName), 'KEY');
    return dir;
  };

  const backups = (prefix = '@') =>
    fs.readdirSync(installPath).filter(n => n.startsWith(prefix) && n.includes('.bak-'));

  beforeEach(() => {
    counter = 0;
    runnerBusy = false;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-replace-'));
    installPath = path.join(tmpDir, 'server');
    workshopPath = path.join(tmpDir, 'workshop');
    fs.mkdirSync(installPath, { recursive: true });
    fs.mkdirSync(workshopPath, { recursive: true });

    dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    const now = new Date();
    dbInst.db
      .update(steamSettings)
      .set({ steamWorkshopPath: workshopPath, updatedAt: now })
      .where(eq(steamSettings.id, 'default'))
      .run();
    server = dbInst.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'Chernarus',
        installPath,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    dbInst.db
      .insert(servers)
      .values({
        id: OTHER_SERVER_ID,
        name: 'Other',
        installPath: path.join(tmpDir, 'other'),
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    taskRegistry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
    const runner = { isBusy: () => runnerBusy } as unknown as SteamRunnerService;
    fetchMetadata = vi.fn(
      async (ids: string[]) =>
        new Map(ids.map(id => [id, { title: id, sizeBytes: 1, remoteUpdatedAt: FRESH }])),
    );
    modSync = new ModSyncService({
      db: dbInst.db,
      workshop: { fetchPublishedFileMetadataMap: fetchMetadata },
      steamHealth: {
        assertReady: vi.fn().mockResolvedValue(undefined),
      } as unknown as SteamHealthService,
      taskRegistry,
      runner,
    });
    downloadBatch = vi.spyOn(modSync, 'downloadBatch').mockResolvedValue(TASK);
    logger = { info: vi.fn(), warn: vi.fn() };
    service = new ModReplaceService({ db: dbInst.db, taskRegistry, modSync, runner, logger });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    dbInst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('classification (AC-14)', () => {
    it('skips unknown ids, other-server mods, local mods, links, missing folders and files', async () => {
      const other = addMod({ folderName: '@Other', serverId: OTHER_SERVER_ID });
      const local = addMod({ folderName: '@Local', sourceType: 'local', workshopId: null });
      realFolder('@Local');
      const linked = addMod({ folderName: '@Linked' });
      fs.mkdirSync(path.join(tmpDir, 'target'));
      fs.symlinkSync(path.join(tmpDir, 'target'), path.join(installPath, '@Linked'), 'junction');
      const missing = addMod({ folderName: '@Missing' });
      const file = addMod({ folderName: '@File' });
      fs.writeFileSync(path.join(installPath, '@File'), 'x');
      const unknown = uuid(99);
      const rename = vi.spyOn(fs, 'renameSync');

      const res = await service.replace(server, [
        unknown,
        other.id,
        local.id,
        linked.id,
        missing.id,
        file.id,
      ]);

      expect(res.results.every(r => (r.reason ?? '').length > 0)).toBe(true);
      expect(res.results.map(r => r.reason)).toEqual([
        'the mod is not on this server',
        'the mod is not on this server',
        'the mod is not a Steam Workshop mod',
        'the mod folder is not a real folder (already linked or missing)',
        'the mod folder is not a real folder (already linked or missing)',
        'the mod folder is not a real folder (already linked or missing)',
      ]);
      expect(res.results.map(r => [r.modId, r.outcome, r.reasonCode])).toEqual([
        [unknown, 'skipped', 'MOD_NOT_FOUND'],
        [other.id, 'skipped', 'MOD_NOT_FOUND'],
        [local.id, 'skipped', 'NOT_WORKSHOP'],
        [linked.id, 'skipped', 'NOT_A_REAL_FOLDER'],
        [missing.id, 'skipped', 'NOT_A_REAL_FOLDER'],
        [file.id, 'skipped', 'NOT_A_REAL_FOLDER'],
      ]);
      expect(rename).not.toHaveBeenCalled();
      expect(downloadBatch).not.toHaveBeenCalled();
      expect(res.task).toBeUndefined();
    });

    it('continues with the eligible mods when others are skipped', async () => {
      const skippedMod = addMod({ folderName: '@Missing' });
      const good = addMod({ folderName: '@Good' });
      realFolder('@Good');
      content(good);

      const res = await service.replace(server, [skippedMod.id, good.id]);

      expect(res.results.map(r => r.outcome)).toEqual(['skipped', 'replaced']);
    });

    it('handles a duplicated id once', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);

      const res = await service.replace(server, [mod.id, mod.id]);

      expect(res.results).toHaveLength(1);
      expect(backups()).toHaveLength(1);
    });
  });

  describe('content exists (AC-9, AC-10)', () => {
    it('backs up, links, syncs keys for an enabled mod, marks synced and downloads nothing', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      const dir = content(mod, 'cf.bikey');

      const res = await service.replace(server, [mod.id]);

      const [item] = res.results;
      expect(item?.outcome).toBe('replaced');
      expect(item?.backupName).toMatch(/^@CF\.bak-\d{8}-\d{6}$/);
      expect(item?.backupName).not.toContain(path.sep);
      expect(fs.lstatSync(path.join(installPath, '@CF')).isSymbolicLink()).toBe(true);
      expect(fs.realpathSync(path.join(installPath, '@CF'))).toBe(fs.realpathSync(dir));
      expect(
        fs.readFileSync(
          path.join(installPath, item?.backupName ?? '', 'addons', 'old.pbo'),
          'utf8',
        ),
      ).toBe('old-data');
      expect(fs.existsSync(path.join(installPath, 'keys', 'cf.bikey'))).toBe(true);
      const row = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(row?.syncedWorkshopUpdatedAt).not.toBeNull();
      expect(row?.lastSyncedAt).not.toBeNull();
      expect(downloadBatch).not.toHaveBeenCalled();
      expect(res.task).toBeUndefined();
      expect(res.downloadError).toBeUndefined();
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('does not sync keys for a disabled mod but still links and marks synced', async () => {
      const mod = addMod({ folderName: '@Off', enabled: false });
      realFolder('@Off');
      content(mod, 'off.bikey');

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]?.outcome).toBe('replaced');
      expect(fs.existsSync(path.join(installPath, 'keys', 'off.bikey'))).toBe(false);
      const row = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(row?.lastSyncedAt).not.toBeNull();
    });

    it('fetches Steam metadata before touching any folder, then stamps the fresh date', async () => {
      const mod = addMod({ folderName: '@CF', remoteUpdatedAt: STALE });
      realFolder('@CF');
      content(mod);
      let backupsAtFetch = -1;
      fetchMetadata.mockImplementationOnce(async (ids: string[]) => {
        backupsAtFetch = backups().length;
        return new Map(ids.map(id => [id, { title: id, sizeBytes: 1, remoteUpdatedAt: FRESH }]));
      });

      await service.replace(server, [mod.id]);

      expect(backupsAtFetch).toBe(0);
      expect(fetchMetadata).toHaveBeenCalledTimes(1);
      expect(fetchMetadata).toHaveBeenCalledWith([mod.workshopId]);
      const row = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(row?.remoteUpdatedAt).toEqual(FRESH);
      expect(row?.syncedWorkshopUpdatedAt).toEqual(FRESH);
      expect(row?.remoteCheckedAt).not.toBeNull();
      expect(row?.lastSyncedAt).not.toBeNull();
    });

    it('links but does not stamp synced when the Steam fetch fails', async () => {
      const mod = addMod({ folderName: '@CF', remoteUpdatedAt: STALE });
      realFolder('@CF');
      content(mod);
      fetchMetadata.mockRejectedValueOnce(new Error('Steam down'));

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]?.outcome).toBe('replaced');
      expect(fs.lstatSync(path.join(installPath, '@CF')).isSymbolicLink()).toBe(true);
      const row = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(row?.syncedWorkshopUpdatedAt).toBeNull();
      expect(row?.lastSyncedAt).toBeNull();
      expect(row?.remoteUpdatedAt).toEqual(STALE);
    });

    it('links but does not stamp synced when Steam gives no update date', async () => {
      const mod = addMod({ folderName: '@CF', remoteUpdatedAt: STALE });
      realFolder('@CF');
      content(mod);
      fetchMetadata.mockResolvedValueOnce(
        new Map([[mod.workshopId ?? '', { title: 'CF', sizeBytes: 1, remoteUpdatedAt: null }]]),
      );

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]?.outcome).toBe('replaced');
      const row = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(row?.syncedWorkshopUpdatedAt).toBeNull();
      expect(row?.lastSyncedAt).toBeNull();
      expect(row?.remoteUpdatedAt).toEqual(STALE);
    });

    it('links but does not stamp synced when Steam omits the mod', async () => {
      const mod = addMod({ folderName: '@CF', remoteUpdatedAt: STALE });
      realFolder('@CF');
      content(mod);
      fetchMetadata.mockResolvedValueOnce(new Map());

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]?.outcome).toBe('replaced');
      const row = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(row?.syncedWorkshopUpdatedAt).toBeNull();
      expect(row?.lastSyncedAt).toBeNull();
    });
  });

  describe('content missing (AC-11, D-2)', () => {
    it('backs up, reports awaiting_download and starts one selected download for those mods only', async () => {
      const present = addMod({ folderName: '@Present' });
      realFolder('@Present');
      content(present);
      const absentA = addMod({ folderName: '@AbsentA' });
      const absentB = addMod({ folderName: '@AbsentB' });
      realFolder('@AbsentA');
      realFolder('@AbsentB');

      const res = await service.replace(server, [present.id, absentA.id, absentB.id]);

      expect(res.results.map(r => r.outcome)).toEqual([
        'replaced',
        'awaiting_download',
        'awaiting_download',
      ]);
      expect(backups('@Absent')).toHaveLength(2);
      expect(fs.existsSync(path.join(installPath, '@AbsentA'))).toBe(false);
      expect(downloadBatch).toHaveBeenCalledTimes(1);
      expect(downloadBatch).toHaveBeenCalledWith(server, {
        scope: 'selected',
        modIds: [absentA.id, absentB.id],
      });
      expect(res.task).toEqual(TASK);
      expect(res.downloadError).toBeUndefined();
    });

    it('reports downloadError and keeps the backups when the download cannot start', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      downloadBatch.mockRejectedValue(new Error('another task won the lock'));

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]?.outcome).toBe('awaiting_download');
      expect(res.task).toBeUndefined();
      expect(res.downloadError).toBe('another task won the lock');
      expect(backups()).toHaveLength(1);
      expect(fs.existsSync(path.join(installPath, '@CF'))).toBe(false);
    });

    it('stringifies a non-Error download failure', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      downloadBatch.mockRejectedValue('plain');

      expect((await service.replace(server, [mod.id])).downloadError).toBe('plain');
    });

    it('checks the download preconditions for the mods that need a download', async () => {
      const mod = addMod({ folderName: '@CF', workshopId: '1559212036' });
      realFolder('@CF');
      const assertPreconditions = vi.spyOn(modSync, 'assertPreconditions');

      await service.replace(server, [mod.id]);

      expect(assertPreconditions).toHaveBeenCalledWith(server, ['1559212036']);
    });

    it('renames nothing when the download preconditions fail', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      vi.spyOn(modSync, 'assertPreconditions').mockRejectedValue(
        Object.assign(new Error('bad steamcmd'), {
          statusCode: 409,
          errorCode: 'INVALID_STEAMCMD_PATH',
        }),
      );

      await expect(service.replace(server, [mod.id])).rejects.toMatchObject({
        errorCode: 'INVALID_STEAMCMD_PATH',
      });
      expect(fs.existsSync(path.join(installPath, '@CF', 'addons', 'old.pbo'))).toBe(true);
      expect(backups()).toHaveLength(0);
    });
  });

  describe('guards (AC-12, AC-13, NFR-6)', () => {
    it.each(['starting', 'running', 'stopping'] as const)(
      'answers 409 SERVER_RUNNING_CONFIG_LOCKED and renames nothing while the server is %s',
      async status => {
        const mod = addMod({ folderName: '@CF' });
        realFolder('@CF');
        content(mod);
        // The caller's row is stale (idle); the guard re-reads the database.
        dbInst.db.update(servers).set({ status }).where(eq(servers.id, SERVER_ID)).run();
        const rename = vi.spyOn(fs, 'renameSync');

        await expect(service.replace(server, [mod.id])).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
        });
        expect(rename).not.toHaveBeenCalled();
        expect(backups()).toHaveLength(0);
      },
    );

    it('answers 409 TASK_CONCURRENCY_CONFLICT when the runner is busy and renames nothing', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);
      runnerBusy = true;
      const rename = vi.spyOn(fs, 'renameSync');

      await expect(service.replace(server, [mod.id])).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'TASK_CONCURRENCY_CONFLICT',
      });
      expect(rename).not.toHaveBeenCalled();
    });

    it('answers 409 TASK_CONCURRENCY_CONFLICT when a SteamCMD task is running and renames nothing', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);
      vi.spyOn(taskRegistry, 'isSteamCmdBusy').mockReturnValue(true);
      const rename = vi.spyOn(fs, 'renameSync');

      await expect(service.replace(server, [mod.id])).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'TASK_CONCURRENCY_CONFLICT',
      });
      expect(rename).not.toHaveBeenCalled();
    });

    it('answers 409 STEAM_WORKSHOP_PATH_NOT_CONFIGURED and renames nothing', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      dbInst.db
        .update(steamSettings)
        .set({ steamWorkshopPath: null })
        .where(eq(steamSettings.id, 'default'))
        .run();
      const rename = vi.spyOn(fs, 'renameSync');

      await expect(service.replace(server, [mod.id])).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'STEAM_WORKSHOP_PATH_NOT_CONFIGURED',
      });
      expect(rename).not.toHaveBeenCalled();
    });

    it('does not await between the busy check and the last rename, also after a download precheck', async () => {
      const present = addMod({ folderName: '@Present' });
      realFolder('@Present');
      content(present);
      const absent = addMod({ folderName: '@Absent' });
      realFolder('@Absent');
      let interleaved = false;
      vi.spyOn(taskRegistry, 'isSteamCmdBusy').mockImplementation(() => {
        queueMicrotask(() => {
          interleaved = true;
        });
        return false;
      });
      const realRename = fs.renameSync.bind(fs);
      const seen: boolean[] = [];
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        seen.push(interleaved);
        realRename(from, to);
      });

      await service.replace(server, [present.id, absent.id]);

      expect(seen).toHaveLength(2);
      expect(seen).toEqual([false, false]);
    });
  });

  describe('path safety (AC-15)', () => {
    it('fails a mod whose folderName is invalid with STORAGE_PATH_INVALID and renames nothing', async () => {
      // A row edited behind the validation: `..` is forbidden but the directory exists.
      const mod = addMod({ folderName: '@a..b' });
      realFolder('@a..b');
      const rename = vi.spyOn(fs, 'renameSync');

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]).toMatchObject({
        outcome: 'failed',
        reasonCode: 'STORAGE_PATH_INVALID',
      });
      expect(rename).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(installPath, '@a..b', 'addons', 'old.pbo'))).toBe(true);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('failures and rollback (AC-16)', () => {
    it('restores the original folder when the link cannot be created, and logs the failure', async () => {
      const mod = addMod({ folderName: '@CF', workshopId: '1559212036' });
      realFolder('@CF');
      content(mod);
      vi.spyOn(fs, 'symlinkSync').mockImplementation(() => {
        throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      });

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]).toMatchObject({ outcome: 'failed', reasonCode: 'LINK_FAILED' });
      expect(res.results[0]?.reason).toContain('EPERM');
      expect(fs.readFileSync(path.join(installPath, '@CF', 'addons', 'old.pbo'), 'utf8')).toBe(
        'old-data',
      );
      expect(backups()).toHaveLength(0);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      const [fields, message] = logger.warn.mock.calls[0] ?? [];
      expect(message).toEqual(expect.any(String));
      expect(fields).toMatchObject({
        taskId: null,
        serverId: SERVER_ID,
        modId: mod.id,
        workshopId: '1559212036',
        modName: 'CF',
        stage: 'linking',
        reasonCode: 'LINK_FAILED',
        reason: expect.any(String),
        detail: expect.stringContaining('EPERM'),
      });
      expect(Object.keys(fields)).toEqual(expect.arrayContaining(['code', 'cancelled', 'stalled']));
    });

    it('keeps the backup and says so when the restore also fails', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);
      vi.spyOn(fs, 'symlinkSync').mockImplementation(() => {
        throw new Error('EPERM');
      });
      const realRename = fs.renameSync.bind(fs);
      let calls = 0;
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        calls += 1;
        if (calls > 1) throw new Error('EBUSY');
        realRename(from, to);
      });

      const res = await service.replace(server, [mod.id]);

      const item = res.results[0];
      expect(item?.outcome).toBe('failed');
      expect(item?.backupName).toMatch(/^@CF\.bak-/);
      expect(item?.reason).toContain('restore failed');
      expect(item?.reason).toContain(item?.backupName ?? '?');
      expect(
        fs.existsSync(path.join(installPath, item?.backupName ?? '?', 'addons', 'old.pbo')),
      ).toBe(true);
    });

    it('keeps the backup and the link when only the key sync fails', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);
      // A file named `keys` makes the key directory unusable.
      fs.writeFileSync(path.join(installPath, 'keys'), 'not a dir');

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]).toMatchObject({ outcome: 'failed', reasonCode: 'KEYS_FAILED' });
      expect(res.results[0]?.reason).toMatch(
        /; the link and the backup stay, check the keys folder and run Verify$/,
      );
      expect(JSON.stringify(res)).not.toContain(tmpDir);
      expect(fs.lstatSync(path.join(installPath, '@CF')).isSymbolicLink()).toBe(true);
      expect(backups()).toHaveLength(1);
    });

    it('reports META_MISMATCH and restores the folder when the content belongs to another item', async () => {
      const mod = addMod({ folderName: '@CF', workshopId: '1559212036' });
      realFolder('@CF');
      const dir = content(mod);
      fs.writeFileSync(path.join(dir, 'meta.cpp'), 'publishedid = 42;\n');

      const res = await service.replace(server, [mod.id]);

      expect(res.results[0]).toMatchObject({ outcome: 'failed', reasonCode: 'META_MISMATCH' });
      expect(fs.existsSync(path.join(installPath, '@CF', 'addons', 'old.pbo'))).toBe(true);
      expect(backups()).toHaveLength(0);
    });

    it('does not put an absolute path into any reason', async () => {
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);
      vi.spyOn(fs, 'symlinkSync').mockImplementation(() => {
        throw new Error(`EPERM ${installPath}`);
      });

      const res = await service.replace(server, [mod.id]);

      expect(JSON.stringify(res)).not.toContain(tmpDir);
    });

    it('continues with the next mod after a failed one', async () => {
      const bad = addMod({ folderName: '@Bad' });
      realFolder('@Bad');
      const good = addMod({ folderName: '@Good' });
      realFolder('@Good');
      content(good);
      const realRename = fs.renameSync.bind(fs);
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        if (String(from).endsWith('@Bad')) throw new Error('EBUSY');
        realRename(from, to);
      });

      const res = await service.replace(server, [bad.id, good.id]);

      expect(res.results[0]).toMatchObject({ outcome: 'failed', reasonCode: 'BACKUP_FAILED' });
      expect(res.results[1]?.outcome).toBe('replaced');
      expect(fs.existsSync(path.join(installPath, '@Bad', 'addons', 'old.pbo'))).toBe(true);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn.mock.calls[0]?.[0]).toMatchObject({
        modId: bad.id,
        reasonCode: 'BACKUP_FAILED',
      });
    });

    it('works without a logger', async () => {
      const bare = new ModReplaceService({
        db: dbInst.db,
        taskRegistry,
        modSync,
        runner: { isBusy: () => false } as unknown as SteamRunnerService,
      });
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);
      vi.spyOn(fs, 'symlinkSync').mockImplementation(() => {
        throw new Error('EPERM');
      });

      expect((await bare.replace(server, [mod.id])).results[0]?.outcome).toBe('failed');
    });

    it('uses the default runner when none is injected', async () => {
      const bare = new ModReplaceService({ db: dbInst.db, taskRegistry, modSync });
      const mod = addMod({ folderName: '@CF' });
      realFolder('@CF');
      content(mod);

      expect((await bare.replace(server, [mod.id])).results[0]?.outcome).toBe('replaced');
    });
  });
});
