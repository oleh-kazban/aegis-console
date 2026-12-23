import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addServerModSchema,
  batchAddServerModsSchema,
  importServerModsSchema,
  MOD_LOAD_TARGET,
  MOD_SOURCE_TYPE,
  updateServerModSchema,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  initDatabase,
  type Server,
  type ServerMod,
  serverMods,
  servers,
} from '@aegis/database';

import { ServiceError } from '../service-error';
import { type PublishedFileMetadata, SteamWorkshopError } from '../steam/steam-workshop.service';

import { ModService } from './mod.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_SERVER_ID = '22222222-2222-4222-a222-222222222222';
const M_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const M_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const M_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const M_D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OLD = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const LOCAL = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const KEPT = '12121212-1212-4212-8212-121212121212';
const FOREIGN = '34343434-3434-4343-8343-343434343434';
const FIXED = new Date('2026-11-01T10:00:00.000Z');
const REMOTE = new Date('2026-11-10T10:00:00.000Z');

function catchServiceError(action: () => unknown): ServiceError {
  try {
    action();
  } catch (err) {
    if (err instanceof ServiceError) return err;
    throw err;
  }
  throw new Error('Expected a ServiceError, nothing was thrown');
}

async function catchServiceErrorAsync(action: () => Promise<unknown>): Promise<ServiceError> {
  try {
    await action();
  } catch (err) {
    if (err instanceof ServiceError) return err;
    throw err;
  }
  throw new Error('Expected a ServiceError, nothing was rejected');
}

describe('ModService', () => {
  let dbInstance: DatabaseInstance;
  let service: ModService;
  let fetchMetadata: ReturnType<typeof vi.fn>;

  const serverRow = (id = SERVER_ID) =>
    dbInstance.db.select().from(servers).where(eq(servers.id, id)).get() as Server;

  const setStatus = (status: Server['status'], id = SERVER_ID) =>
    dbInstance.db.update(servers).set({ status }).where(eq(servers.id, id)).run();

  const rowsOf = (id = SERVER_ID) =>
    dbInstance.db.select().from(serverMods).where(eq(serverMods.serverId, id)).all();

  const seedServer = (id: string, name: string, ports: [number, number, number]) => {
    dbInstance.db
      .insert(servers)
      .values({
        id,
        name,
        status: 'stopped',
        installPath: `/opt/dayz/${name}`,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        gamePort: ports[0],
        queryPort: ports[1],
        rconPort: ports[2],
        isDefault: false,
        createdAt: FIXED,
        updatedAt: FIXED,
      })
      .run();
  };

  const seedMod = (id: string, overrides: Partial<typeof serverMods.$inferInsert> = {}) => {
    dbInstance.db
      .insert(serverMods)
      .values({
        id,
        serverId: SERVER_ID,
        sourceType: MOD_SOURCE_TYPE.WORKSHOP,
        loadTarget: MOD_LOAD_TARGET.CLIENT_SERVER,
        workshopId: null,
        folderName: `@${id}`,
        name: id,
        sizeBytes: null,
        remoteUpdatedAt: null,
        syncedWorkshopUpdatedAt: null,
        lastSyncedAt: null,
        enabled: true,
        loadOrder: 0,
        createdAt: FIXED,
        updatedAt: FIXED,
        ...overrides,
      })
      .run();
    return dbInstance.db.select().from(serverMods).where(eq(serverMods.id, id)).get() as ServerMod;
  };

  const seedWorkshop = (id: string, workshopId: string, loadOrder: number, folder = `@${id}`) =>
    seedMod(id, { workshopId, loadOrder, folderName: folder, name: id });

  const seedLocal = (id: string, loadOrder: number) =>
    seedMod(id, { sourceType: MOD_SOURCE_TYPE.LOCAL, loadOrder });

  const metadata = (title: string | null, sizeBytes = 100): PublishedFileMetadata => ({
    title,
    sizeBytes,
    remoteUpdatedAt: REMOTE,
  });

  const presetInput = (
    mode: 'merge' | 'replace',
    clientMods: [string, string][],
    serverOnlyMods: [string, string][] = [],
  ) =>
    importServerModsSchema.parse({
      mode,
      preset: {
        steamWsMods: clientMods.map(([workshopId, name]) => ({ workshopId, name })),
        steamWsServerMods: serverOnlyMods.map(([workshopId, name]) => ({ workshopId, name })),
      },
    });

  const workshopInput = (workshopId: string, name: string, folderName: string, extra = {}) =>
    addServerModSchema.parse({
      sourceType: 'workshop',
      workshopId,
      name,
      folderName,
      ...extra,
    });

  beforeEach(() => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    seedServer(SERVER_ID, 'alpha', [2302, 27016, 2310]);
    seedServer(OTHER_SERVER_ID, 'beta', [2402, 27018, 2410]);
    fetchMetadata = vi.fn().mockResolvedValue(new Map());
    service = new ModService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      workshop: { fetchPublishedFileMetadataMap: fetchMetadata },
    });
  });

  afterEach(() => {
    dbInstance.close();
  });

  describe('reads', () => {
    it('list returns the server mods ordered by loadOrder and no foreign mods', () => {
      seedWorkshop(M_B, '200', 1);
      seedWorkshop(M_A, '100', 0);
      seedMod(FOREIGN, { serverId: OTHER_SERVER_ID, workshopId: '300' });

      expect(service.list(SERVER_ID).map(m => m.id)).toEqual([M_A, M_B]);
    });

    it('findInServer finds a mod of that server and ignores a mod of another server', () => {
      seedWorkshop(M_A, '100', 0);
      seedMod(FOREIGN, { serverId: OTHER_SERVER_ID, workshopId: '300' });

      expect(service.findInServer(SERVER_ID, M_A)?.id).toBe(M_A);
      expect(service.findInServer(SERVER_ID, FOREIGN)).toBeUndefined();
      expect(service.findInServer(SERVER_ID, 'missing')).toBeUndefined();
    });

    it('getList returns mods, launch preview and the update-available count', () => {
      seedMod(M_A, {
        workshopId: '100',
        folderName: '@CF',
        remoteUpdatedAt: REMOTE,
        syncedWorkshopUpdatedAt: FIXED,
        loadOrder: 0,
      });
      seedLocal(M_B, 1);

      const list = service.getList(SERVER_ID);

      expect(list.mods.map(m => m.syncStatus)).toEqual(['update_available', 'local']);
      expect(list.updateAvailableCount).toBe(1);
      expect(list.launchPreview.modFlag).toBe(`-mod=@CF;@${M_B}`);
    });

    it('getList of an unknown server returns an empty list without disk metadata', () => {
      const list = service.getList('99999999-9999-4999-8999-999999999999');

      expect(list.mods).toEqual([]);
      expect(list.updateAvailableCount).toBe(0);
    });

    it('getList allows deleting the Workshop cache only for ids no other server uses', () => {
      seedWorkshop(M_A, '100', 0);
      seedWorkshop(M_B, '200', 1);
      seedLocal(M_C, 2);
      seedMod(FOREIGN, { serverId: OTHER_SERVER_ID, workshopId: '200' });

      const flags = Object.fromEntries(
        service.getList(SERVER_ID).mods.map(m => [m.id, m.canDeleteWorkshopCache]),
      );

      expect(flags).toEqual({ [M_A]: true, [M_B]: false, [M_C]: false });
    });

    it('getList reports real_folder for a real Workshop folder, but not for a local mod or a link', () => {
      const installPath = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-list-'));
      try {
        dbInstance.db.update(servers).set({ installPath }).where(eq(servers.id, SERVER_ID)).run();
        seedWorkshop(M_A, '100', 0, '@RealWorkshop');
        seedWorkshop(M_B, '200', 1, '@Linked');
        seedMod(M_C, {
          sourceType: MOD_SOURCE_TYPE.LOCAL,
          loadOrder: 2,
          folderName: '@RealLocal',
        });
        fs.mkdirSync(path.join(installPath, '@RealWorkshop'));
        fs.mkdirSync(path.join(installPath, '@RealLocal'));
        fs.mkdirSync(path.join(installPath, 'target'));
        fs.symlinkSync(
          path.join(installPath, 'target'),
          path.join(installPath, '@Linked'),
          'junction',
        );

        const status = Object.fromEntries(
          service.getList(SERVER_ID).mods.map(m => [m.id, m.installStatus]),
        );

        expect(status).toEqual({ [M_A]: 'real_folder', [M_B]: 'installed', [M_C]: 'installed' });
      } finally {
        fs.rmSync(installPath, { recursive: true, force: true });
      }
    });

    it('exportPreset lists enabled workshop mods only, split by load target, without local mods', () => {
      seedMod(M_A, { workshopId: '100', name: 'A', loadOrder: 0 });
      seedMod(M_B, {
        workshopId: '200',
        name: 'B',
        loadOrder: 1,
        loadTarget: MOD_LOAD_TARGET.SERVER_ONLY,
      });
      seedMod(M_C, { workshopId: '300', name: 'C', loadOrder: 2, enabled: false });
      seedLocal(M_D, 3);

      expect(service.exportPreset(SERVER_ID, false)).toEqual({
        steamWsMods: [{ workshopId: '100', name: 'A' }],
        steamWsServerMods: [{ workshopId: '200', name: 'B' }],
      });
    });

    it('exportPreset includes disabled workshop mods when asked', () => {
      seedMod(M_A, { workshopId: '100', name: 'A', loadOrder: 0 });
      seedMod(M_C, { workshopId: '300', name: 'C', loadOrder: 1, enabled: false });

      expect(service.exportPreset(SERVER_ID, true).steamWsMods).toEqual([
        { workshopId: '100', name: 'A' },
        { workshopId: '300', name: 'C' },
      ]);
    });
  });

  describe('assertConfigUnlocked', () => {
    it('does nothing for a stopped server', () => {
      expect(() => service.assertConfigUnlocked(serverRow())).not.toThrow();
    });

    it.each(['running', 'starting', 'stopping'] as const)(
      'throws 409 SERVER_RUNNING_CONFIG_LOCKED with id, name and status when the server is %s',
      status => {
        setStatus(status);

        const err = catchServiceError(() => service.assertConfigUnlocked(serverRow()));

        expect(err.statusCode).toBe(409);
        expect(err.errorCode).toBe('SERVER_RUNNING_CONFIG_LOCKED');
        expect(err.message).toBe('Cannot modify server mods while the server process is active.');
        expect(err.params).toEqual({ id: SERVER_ID, name: 'alpha', status });
      },
    );
  });

  describe('add', () => {
    it('appends a workshop mod at max(loadOrder) + 1 and links its workshop id', () => {
      seedWorkshop(M_A, '100', 4);

      const created = service.add(serverRow(), workshopInput('200', 'CF', '@CF'));

      expect(created).toMatchObject({
        serverId: SERVER_ID,
        sourceType: 'workshop',
        workshopId: '200',
        folderName: '@CF',
        loadOrder: 5,
        syncedWorkshopUpdatedAt: null,
        lastSyncedAt: null,
      });
      expect(rowsOf()).toHaveLength(2);
    });

    it('starts the load order at 0 on a server without mods', () => {
      expect(service.add(serverRow(), workshopInput('200', 'CF', '@CF')).loadOrder).toBe(0);
    });

    it('marks an installed workshop mod as synced to its remote update time', () => {
      const created = service.add(
        serverRow(),
        workshopInput('200', 'CF', '@CF', {
          remoteUpdatedAt: REMOTE.toISOString(),
          markAsInstalled: true,
        }),
      );

      expect(created.remoteUpdatedAt).toEqual(REMOTE);
      expect(created.syncedWorkshopUpdatedAt).toEqual(REMOTE);
      expect(created.lastSyncedAt).toBeInstanceOf(Date);
    });

    it('records when Steam metadata was checked for a workshop mod and leaves it null otherwise', () => {
      const withMeta = service.add(
        serverRow(),
        workshopInput('200', 'CF', '@CF', { remoteUpdatedAt: REMOTE.toISOString() }),
      );
      const without = service.add(serverRow(), workshopInput('300', 'COT', '@COT'));

      expect(withMeta.remoteCheckedAt).toBeInstanceOf(Date);
      expect(without.remoteCheckedAt).toBeNull();
    });

    it('stores a local mod without workshop fields', () => {
      const created = service.add(
        serverRow(),
        addServerModSchema.parse({ sourceType: 'local', name: 'Scripts', folderName: '@Scripts' }),
      );

      expect(created).toMatchObject({
        sourceType: 'local',
        workshopId: null,
        sizeBytes: null,
        remoteUpdatedAt: null,
      });
    });

    it('refuses a workshop id already on the server with 409 and a workshopId field error', () => {
      seedWorkshop(M_A, '100', 0);

      const err = catchServiceError(() =>
        service.add(serverRow(), workshopInput('100', 'Dup', '@Dup')),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('MOD_ALREADY_INSTALLED');
      expect(err.params).toEqual({ identifier: '100' });
      expect(err.fieldErrors?.workshopId?.code).toBe('MOD_ALREADY_INSTALLED');
      expect(rowsOf()).toHaveLength(1);
    });

    it('refuses a folder name used on the server, ignoring case, with a folderName field error', () => {
      seedWorkshop(M_A, '100', 0, '@CF');

      const err = catchServiceError(() =>
        service.add(serverRow(), workshopInput('200', 'Other', '@cf')),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('MOD_ALREADY_INSTALLED');
      expect(err.params).toEqual({ identifier: '@cf' });
      expect(err.fieldErrors?.folderName?.code).toBe('MOD_ALREADY_INSTALLED');
    });

    it('accepts a workshop id that only exists on another server', () => {
      seedMod(FOREIGN, { serverId: OTHER_SERVER_ID, workshopId: '100', folderName: '@CF' });

      expect(service.add(serverRow(), workshopInput('100', 'CF', '@CF')).serverId).toBe(SERVER_ID);
    });
  });

  describe('addBatch', () => {
    const batch = (mods: Record<string, unknown>[], extra = {}) =>
      batchAddServerModsSchema.parse({ mods, ...extra });

    it('skips workshop ids already on the server and appends the rest in order', () => {
      seedWorkshop(M_A, '100', 0, '@CF');

      const result = service.addBatch(
        serverRow(),
        batch([
          { workshopId: '100', name: 'CF again', folderName: '@CF2' },
          { workshopId: '200', name: 'COT', folderName: '@COT' },
        ]),
      );

      expect(result.skippedCount).toBe(1);
      expect(result.added.map(m => m.workshopId)).toEqual(['200']);
      expect(result.mods.map(m => m.loadOrder)).toEqual([0, 1]);
    });

    it('skips a workshop id repeated inside the batch', () => {
      const result = service.addBatch(
        serverRow(),
        batch([
          { workshopId: '200', name: 'COT', folderName: '@COT' },
          { workshopId: '200', name: 'COT 2', folderName: '@COT2' },
        ]),
      );

      expect(result.skippedCount).toBe(1);
      expect(result.added).toHaveLength(1);
    });

    it('disambiguates a colliding folder with the workshop id', () => {
      seedWorkshop(M_A, '100', 0, '@CF');

      const result = service.addBatch(
        serverRow(),
        batch([{ workshopId: '300', name: 'Dabs', folderName: '@cf' }]),
      );

      expect(result.added[0].folderName).toBe('@cf_300');
    });

    it('records remoteCheckedAt for batch items that carry a Steam date only', () => {
      const result = service.addBatch(
        serverRow(),
        batch([
          { workshopId: '200', name: 'A', folderName: '@A', remoteUpdatedAt: REMOTE.toISOString() },
          { workshopId: '300', name: 'B', folderName: '@B' },
        ]),
      );

      const byId = new Map(rowsOf().map(r => [r.workshopId, r]));
      expect(byId.get('200')?.remoteCheckedAt).toBeInstanceOf(Date);
      expect(byId.get('300')?.remoteCheckedAt).toBeNull();
      expect(result.added).toHaveLength(2);
    });

    it('lets a per-item markAsInstalled override the batch value', () => {
      const result = service.addBatch(
        serverRow(),
        batch(
          [
            { workshopId: '200', name: 'A', folderName: '@A', markAsInstalled: false },
            { workshopId: '300', name: 'B', folderName: '@B' },
          ],
          { markAsInstalled: true },
        ),
      );

      expect(result.mods.map(m => m.syncStatus)).toEqual(['not_synced', 'up_to_date']);
    });
  });

  describe('importPreset', () => {
    it('merge appends new mods at max(loadOrder) + 1, skips present ones and counts preset duplicates', async () => {
      seedWorkshop(M_A, '100', 0, '@CF');
      seedLocal(M_B, 3);

      const result = await service.importPreset(
        serverRow(),
        presetInput(
          'merge',
          [
            ['100', 'CF'],
            ['200', 'Clothing'],
          ],
          [['200', 'Clothing again']],
        ),
      );

      expect(result.skippedCount).toBe(2);
      expect(result.removedCount).toBe(0);
      expect(result.added.map(m => [m.workshopId, m.loadOrder])).toEqual([['200', 4]]);
      expect(result.mods).toHaveLength(3);
    });

    it('merge records remoteCheckedAt for imported mods Steam answered for', async () => {
      fetchMetadata.mockResolvedValue(new Map([['200', metadata('Steam Title', 4096)]]));

      await service.importPreset(serverRow(), presetInput('merge', [['200', 'Clothing']]));

      expect(rowsOf().find(r => r.workshopId === '200')?.remoteCheckedAt).toBeInstanceOf(Date);
    });

    it('merge takes name, size and remote time from Steam and derives the folder from the title', async () => {
      fetchMetadata.mockResolvedValue(new Map([['200', metadata('Steam Title', 4096)]]));

      const result = await service.importPreset(
        serverRow(),
        presetInput('merge', [['200', 'Preset Name']]),
      );

      expect(fetchMetadata).toHaveBeenCalledWith(['200']);
      expect(result.added[0]).toMatchObject({
        name: 'Steam Title',
        folderName: '@Steam-Title',
        sizeBytes: 4096,
        remoteUpdatedAt: REMOTE.toISOString(),
        syncStatus: 'not_synced',
      });
    });

    it('falls back to the preset names and null remote details when Steam fails', async () => {
      fetchMetadata.mockRejectedValue(new Error('Steam Web API unreachable'));

      const result = await service.importPreset(
        serverRow(),
        presetInput('merge', [['200', 'CustomMap']]),
      );

      expect(result.added[0]).toMatchObject({
        name: 'CustomMap',
        folderName: '@CustomMap',
        sizeBytes: null,
        remoteUpdatedAt: null,
      });
    });

    it('does not call Steam for an empty preset', async () => {
      await service.importPreset(serverRow(), presetInput('merge', []));

      expect(fetchMetadata).not.toHaveBeenCalled();
    });

    it('replace deletes workshop mods missing from the preset and keeps local mods in their slot', async () => {
      seedWorkshop(OLD, '111', 0);
      seedLocal(LOCAL, 1);

      const result = await service.importPreset(
        serverRow(),
        presetInput('replace', [['222', 'Alpha']], [['333', 'Beta']]),
      );

      expect(result.removedCount).toBe(1);
      expect(result.added.map(m => m.workshopId)).toEqual(['222', '333']);
      expect(result.mods.map(m => [m.workshopId ?? m.id, m.loadOrder, m.loadTarget])).toEqual([
        ['222', 0, 'client_server'],
        [LOCAL, 1, 'client_server'],
        ['333', 2, 'server_only'],
      ]);
      expect(rowsOf().some(r => r.id === OLD)).toBe(false);
    });

    it('replace updates mods already on the server in place and keeps their folder, enabled flag and sync state', async () => {
      seedLocal(LOCAL, 0);
      seedMod(KEPT, {
        workshopId: '100',
        folderName: '@MyCF',
        name: 'CF (renamed)',
        enabled: false,
        loadOrder: 1,
        sizeBytes: 1,
        remoteUpdatedAt: FIXED,
        syncedWorkshopUpdatedAt: FIXED,
        lastSyncedAt: FIXED,
      });
      fetchMetadata.mockResolvedValue(
        new Map([
          ['100', metadata('Community Framework', 4096)],
          ['200', metadata('Alpha', 2048)],
        ]),
      );

      const result = await service.importPreset(
        serverRow(),
        presetInput('replace', [['200', 'Alpha']], [['100', 'CF']]),
      );

      expect(result.removedCount).toBe(0);
      expect(result.added.map(m => m.workshopId)).toEqual(['200']);
      const kept = result.mods.find(m => m.id === KEPT);
      expect(kept).toMatchObject({
        folderName: '@MyCF',
        name: 'CF (renamed)',
        enabled: false,
        loadOrder: 2,
        loadTarget: 'server_only',
        sizeBytes: 4096,
        syncStatus: 'update_available',
        lastSyncedAt: FIXED.toISOString(),
      });
      expect(result.mods.map(m => m.loadOrder)).toEqual([0, 1, 2]);
    });

    it('replace with an empty preset removes every workshop mod and keeps local ones', async () => {
      seedWorkshop(OLD, '111', 0);
      seedLocal(LOCAL, 1);

      const result = await service.importPreset(serverRow(), presetInput('replace', []));

      expect(result.removedCount).toBe(1);
      expect(result.mods.map(m => [m.id, m.loadOrder])).toEqual([[LOCAL, 0]]);
    });

    it('refuses with 409 and writes nothing when the server starts during the Steam lookup', async () => {
      seedWorkshop(OLD, '111', 0);
      fetchMetadata.mockImplementation(async () => {
        setStatus('starting');
        return new Map();
      });

      const err = await catchServiceErrorAsync(() =>
        service.importPreset(serverRow(), presetInput('replace', [['222', 'Alpha']])),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SERVER_RUNNING_CONFIG_LOCKED');
      expect(err.params).toEqual({ id: SERVER_ID, name: 'alpha', status: 'starting' });
      expect(rowsOf().map(r => r.id)).toEqual([OLD]);
    });

    it('refuses with 404 SERVER_NOT_FOUND when the server is deleted during the Steam lookup', async () => {
      fetchMetadata.mockImplementation(async () => {
        dbInstance.db.delete(servers).where(eq(servers.id, SERVER_ID)).run();
        return new Map();
      });
      const stale = serverRow();

      const err = await catchServiceErrorAsync(() =>
        service.importPreset(stale, presetInput('merge', [['222', 'Alpha']])),
      );

      expect(err.statusCode).toBe(404);
      expect(err.errorCode).toBe('SERVER_NOT_FOUND');
      expect(err.params).toEqual({ id: SERVER_ID });
    });
  });

  describe('update', () => {
    it('changes only the given fields', () => {
      const mod = seedWorkshop(M_A, '100', 0, '@CF');

      const updated = service.update(
        serverRow(),
        mod,
        updateServerModSchema.parse({ name: 'Renamed', enabled: false }),
      );

      expect(updated).toMatchObject({ name: 'Renamed', enabled: false, folderName: '@CF' });
    });

    it('refuses a folder name used by another mod, ignoring case, with a field error', () => {
      seedWorkshop(M_A, '100', 0, '@Zero');
      const mod = seedWorkshop(M_B, '200', 1, '@One');

      const err = catchServiceError(() =>
        service.update(serverRow(), mod, updateServerModSchema.parse({ folderName: '@zero' })),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('MOD_ALREADY_INSTALLED');
      expect(err.fieldErrors?.folderName?.code).toBe('MOD_ALREADY_INSTALLED');
    });

    it('lets a mod keep its own folder name', () => {
      const mod = seedWorkshop(M_A, '100', 0, '@CF');

      const updated = service.update(
        serverRow(),
        mod,
        updateServerModSchema.parse({ folderName: '@CF', name: 'Same folder' }),
      );

      expect(updated.name).toBe('Same folder');
    });

    it('copies the mod keys when a disabled mod is enabled and removes them when it is disabled', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-toggle-'));
      try {
        dbInstance.db
          .update(servers)
          .set({ installPath: tmp })
          .where(eq(servers.id, SERVER_ID))
          .run();
        fs.mkdirSync(path.join(tmp, '@CF', 'keys'), { recursive: true });
        fs.writeFileSync(path.join(tmp, '@CF', 'keys', 'cf.bikey'), 'KEY');
        const mod = seedMod(M_A, { workshopId: '100', folderName: '@CF', enabled: false });
        const keyFile = path.join(tmp, 'keys', 'cf.bikey');

        const enabled = service.update(
          serverRow(),
          mod,
          updateServerModSchema.parse({ enabled: true }),
        );
        expect(fs.readFileSync(keyFile, 'utf8')).toBe('KEY');

        service.update(serverRow(), enabled, updateServerModSchema.parse({ enabled: false }));
        expect(fs.existsSync(keyFile)).toBe(false);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('markSynced sets the sync time to the remote update time of a workshop mod', () => {
      const mod = seedMod(M_A, { workshopId: '100', remoteUpdatedAt: REMOTE });

      const updated = service.update(
        serverRow(),
        mod,
        updateServerModSchema.parse({ markSynced: true }),
      );

      expect(updated.syncedWorkshopUpdatedAt).toEqual(REMOTE);
      expect(updated.lastSyncedAt).toBeInstanceOf(Date);
    });

    it('refreshWorkshopMod stores the Steam date and check time so markSynced stamps the fresh date', async () => {
      const mod = seedMod(M_A, { workshopId: '100', remoteUpdatedAt: FIXED });
      fetchMetadata.mockResolvedValue(new Map([['100', metadata('CF', 8192)]]));

      const fresh = await service.refreshWorkshopMod(mod);
      const updated = service.update(
        serverRow(),
        fresh,
        updateServerModSchema.parse({ markSynced: true }),
      );

      expect(fetchMetadata).toHaveBeenCalledWith(['100']);
      expect(updated.remoteUpdatedAt).toEqual(REMOTE);
      expect(updated.syncedWorkshopUpdatedAt).toEqual(REMOTE);
      expect(updated.remoteCheckedAt).toBeInstanceOf(Date);
    });

    it('refreshWorkshopMod rejects with 502 STEAM_WORKSHOP_API_ERROR and changes nothing when Steam returns nothing', async () => {
      const mod = seedMod(M_A, { workshopId: '100', remoteUpdatedAt: FIXED });

      const err = await catchServiceErrorAsync(() => service.refreshWorkshopMod(mod));

      expect(err.statusCode).toBe(502);
      expect(err.errorCode).toBe('STEAM_WORKSHOP_API_ERROR');
      expect(rowsOf()[0]).toMatchObject({ remoteUpdatedAt: FIXED, remoteCheckedAt: null });
    });

    it('refreshWorkshopMod rejects with 502 STEAM_WORKSHOP_API_ERROR and changes nothing when Steam gives no update date', async () => {
      const mod = seedMod(M_A, { workshopId: '100', remoteUpdatedAt: FIXED });
      fetchMetadata.mockResolvedValue(
        new Map([['100', { title: 'CF', sizeBytes: 1, remoteUpdatedAt: null }]]),
      );

      const err = await catchServiceErrorAsync(() => service.refreshWorkshopMod(mod));

      expect(err.statusCode).toBe(502);
      expect(err.errorCode).toBe('STEAM_WORKSHOP_API_ERROR');
      expect(rowsOf()[0]).toMatchObject({
        remoteUpdatedAt: FIXED,
        syncedWorkshopUpdatedAt: null,
        lastSyncedAt: null,
      });
    });

    it('refreshWorkshopMod maps a Steam error to a ServiceError', async () => {
      const mod = seedMod(M_A, { workshopId: '100' });
      fetchMetadata.mockRejectedValue(
        new SteamWorkshopError(502, 'STEAM_WORKSHOP_API_ERROR', 'Steam down'),
      );

      const err = await catchServiceErrorAsync(() => service.refreshWorkshopMod(mod));

      expect(err.errorCode).toBe('STEAM_WORKSHOP_API_ERROR');
    });

    it('refreshWorkshopMod does not call Steam for a local mod', async () => {
      const mod = seedLocal(M_A, 0);

      expect(await service.refreshWorkshopMod(mod)).toBe(mod);
      expect(fetchMetadata).not.toHaveBeenCalled();
    });

    it('markSynced leaves a local mod unsynced', () => {
      const mod = seedLocal(M_A, 0);

      const updated = service.update(
        serverRow(),
        mod,
        updateServerModSchema.parse({ markSynced: true }),
      );

      expect(updated.syncedWorkshopUpdatedAt).toBeNull();
    });
  });

  describe('remove', () => {
    it('deletes the mod and re-packs the load order to 0..n-1', () => {
      seedWorkshop(M_A, '100', 0);
      const middle = seedWorkshop(M_B, '200', 1);
      seedWorkshop(M_C, '300', 2);

      service.remove(serverRow(), middle);

      expect(service.list(SERVER_ID).map(m => [m.id, m.loadOrder])).toEqual([
        [M_A, 0],
        [M_C, 1],
      ]);
    });

    it('does not touch the mods of another server', () => {
      const mod = seedWorkshop(M_A, '100', 0);
      seedMod(FOREIGN, { serverId: OTHER_SERVER_ID, loadOrder: 5 });

      service.remove(serverRow(), mod);

      expect(rowsOf(OTHER_SERVER_ID).map(m => m.loadOrder)).toEqual([5]);
    });
  });

  describe('reorder', () => {
    beforeEach(() => {
      seedWorkshop(M_A, '100', 0);
      seedWorkshop(M_B, '200', 1);
      seedWorkshop(M_C, '300', 2);
    });

    it('applies an exact permutation and returns the new list', () => {
      const result = service.reorder(serverRow(), [M_C, M_A, M_B]);

      expect(result.mods.map(m => [m.id, m.loadOrder])).toEqual([
        [M_C, 0],
        [M_A, 1],
        [M_B, 2],
      ]);
    });

    it.each([
      ['a subset', [M_A, M_B]],
      ['a duplicate', [M_A, M_A, M_B]],
      ['a foreign id', [M_A, M_B, FOREIGN]],
      ['an extra id', [M_A, M_B, M_C, FOREIGN]],
    ])('refuses %s with 400 MOD_REORDER_INVALID and leaves the order untouched', (_label, ids) => {
      const err = catchServiceError(() => service.reorder(serverRow(), ids));

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('MOD_REORDER_INVALID');
      expect(service.list(SERVER_ID).map(m => m.id)).toEqual([M_A, M_B, M_C]);
    });
  });

  describe('checkUpdates', () => {
    it('stores size and remote time from Steam and reports available updates', async () => {
      seedMod(M_A, { workshopId: '100', syncedWorkshopUpdatedAt: FIXED, remoteUpdatedAt: FIXED });
      fetchMetadata.mockResolvedValue(new Map([['100', metadata('CF', 8192)]]));

      const result = await service.checkUpdates(serverRow());

      expect(fetchMetadata).toHaveBeenCalledWith(['100']);
      expect(result.updateAvailableCount).toBe(1);
      expect(result.mods[0]).toMatchObject({ sizeBytes: 8192, syncStatus: 'update_available' });
    });

    it('records remoteCheckedAt for mods Steam answered for and not for unknown ones', async () => {
      seedWorkshop(M_A, '100', 0);
      seedWorkshop(M_B, '200', 1);
      fetchMetadata.mockResolvedValue(new Map([['100', metadata('CF')]]));

      await service.checkUpdates(serverRow());

      const byId = new Map(rowsOf().map(r => [r.workshopId, r]));
      expect(byId.get('100')?.remoteCheckedAt).toBeInstanceOf(Date);
      expect(byId.get('200')?.remoteCheckedAt).toBeNull();
    });

    it('keeps the stored values for a mod Steam does not know', async () => {
      seedMod(M_A, { workshopId: '100', sizeBytes: 77, remoteUpdatedAt: FIXED });

      const result = await service.checkUpdates(serverRow());

      expect(result.mods[0].sizeBytes).toBe(77);
    });

    it('does not call Steam when the server has no workshop mods', async () => {
      seedLocal(M_A, 0);

      const result = await service.checkUpdates(serverRow());

      expect(fetchMetadata).not.toHaveBeenCalled();
      expect(result.mods).toHaveLength(1);
    });

    it('maps a Steam workshop error to a ServiceError with the same status, code and params', async () => {
      seedMod(M_A, { workshopId: '100' });
      fetchMetadata.mockRejectedValue(
        new SteamWorkshopError(502, 'STEAM_WORKSHOP_API_ERROR', 'Steam down', { reason: 'x' }),
      );

      const err = await catchServiceErrorAsync(() => service.checkUpdates(serverRow()));

      expect(err.statusCode).toBe(502);
      expect(err.errorCode).toBe('STEAM_WORKSHOP_API_ERROR');
      expect(err.message).toBe('Steam down');
      expect(err.params).toEqual({ reason: 'x' });
    });

    it('rethrows an unexpected error unchanged', async () => {
      seedMod(M_A, { workshopId: '100' });
      fetchMetadata.mockRejectedValue(new TypeError('boom'));

      await expect(service.checkUpdates(serverRow())).rejects.toBeInstanceOf(TypeError);
    });
  });
});
