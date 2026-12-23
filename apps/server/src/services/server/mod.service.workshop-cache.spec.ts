import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MOD_LOAD_TARGET, MOD_SOURCE_TYPE } from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  initDatabase,
  type Server,
  type ServerMod,
  serverModKeys,
  serverMods,
  servers,
  steamSettings,
} from '@aegis/database';

import { ServiceError } from '../service-error';

import { ModService } from './mod.service';
import { linkWorkshopMod, workshopItemContentPath } from './mod-link.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_SERVER_ID = '22222222-2222-4222-a222-222222222222';
const MOD_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_MOD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const WORKSHOP_ID = '1559212036';
const FOLDER = '@Cached';
const NOW = new Date('2026-11-01T10:00:00.000Z');

describe('ModService workshop cache deletion', () => {
  let dbInstance: DatabaseInstance;
  let tmp: string;
  let installPath: string;
  let workshopRoot: string;
  let inUse: boolean;
  let service: ModService;

  const itemDir = () => workshopItemContentPath(workshopRoot, 221100, WORKSHOP_ID);
  const contentDir = () => path.dirname(itemDir());
  const linkPath = () => path.join(installPath, FOLDER);

  const makeItem = (dir: string) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'file.txt'), 'x');
  };

  const makeDirLink = (target: string, link: string) => {
    fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  };

  const serverRow = () =>
    dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get() as Server;

  const seedServer = (id: string, name: string, ports: [number, number, number], install: string) =>
    dbInstance.db
      .insert(servers)
      .values({
        id,
        name,
        status: 'stopped',
        installPath: install,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        gamePort: ports[0],
        queryPort: ports[1],
        rconPort: ports[2],
        isDefault: false,
        createdAt: NOW,
        updatedAt: NOW,
      })
      .run();

  const seedMod = (id: string, serverId: string, folderName: string, workshopId = WORKSHOP_ID) => {
    dbInstance.db
      .insert(serverMods)
      .values({
        id,
        serverId,
        sourceType: MOD_SOURCE_TYPE.WORKSHOP,
        loadTarget: MOD_LOAD_TARGET.CLIENT_SERVER,
        workshopId,
        folderName,
        name: id,
        enabled: true,
        loadOrder: 0,
        createdAt: NOW,
        updatedAt: NOW,
      })
      .run();
    return dbInstance.db.select().from(serverMods).where(eq(serverMods.id, id)).get() as ServerMod;
  };

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-cache-')));
    installPath = path.join(tmp, 'install');
    workshopRoot = path.join(tmp, 'steam');
    fs.mkdirSync(installPath, { recursive: true });
    fs.mkdirSync(workshopRoot, { recursive: true });
    inUse = false;

    dbInstance = initDatabase({ dbPath: ':memory:' });
    dbInstance.db
      .update(steamSettings)
      .set({ steamWorkshopPath: workshopRoot })
      .where(eq(steamSettings.id, 'default'))
      .run();
    seedServer(SERVER_ID, 'alpha', [2302, 27016, 2310], installPath);
    seedServer(OTHER_SERVER_ID, 'beta', [2402, 27018, 2410], path.join(tmp, 'other-install'));
    service = new ModService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      workshop: { fetchPublishedFileMetadataMap: async () => new Map() },
      isWorkshopIdInUse: () => inUse,
    });
  });

  afterEach(() => {
    dbInstance.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  describe('while a SteamCMD task uses the workshop id', () => {
    const arrange = () => {
      makeItem(itemDir());
      linkWorkshopMod({
        installPath,
        folderName: FOLDER,
        workshopDir: itemDir(),
        workshopId: WORKSHOP_ID,
      });
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);
      dbInstance.db
        .insert(serverModKeys)
        .values({
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          serverId: SERVER_ID,
          modId: MOD_ID,
          keyFileName: 'a.bikey',
          keyFileNameLower: 'a.bikey',
          sourceRelPath: 'keys/a.bikey',
          sha256: 'abc',
          copiedAt: NOW,
        })
        .run();
      fs.mkdirSync(path.join(installPath, 'keys'), { recursive: true });
      fs.writeFileSync(path.join(installPath, 'keys', 'a.bikey'), 'k');
      return mod;
    };

    it('refuses delete with cache using 409 TASK_CONCURRENCY_CONFLICT and changes nothing', () => {
      const mod = arrange();
      inUse = true;

      const error = (() => {
        try {
          service.remove(serverRow(), mod, { deleteCache: true });
        } catch (err) {
          return err;
        }
        return null;
      })();

      expect(error).toBeInstanceOf(ServiceError);
      expect((error as ServiceError).statusCode).toBe(409);
      expect((error as ServiceError).errorCode).toBe('TASK_CONCURRENCY_CONFLICT');
      expect(dbInstance.db.select().from(serverMods).all()).toHaveLength(1);
      expect(dbInstance.db.select().from(serverModKeys).all()).toHaveLength(1);
      expect(fs.lstatSync(linkPath()).isSymbolicLink()).toBe(true);
      expect(fs.existsSync(path.join(itemDir(), 'file.txt'))).toBe(true);
      expect(fs.existsSync(path.join(installPath, 'keys', 'a.bikey'))).toBe(true);
    });

    it('refuses delete without cache using 409 TASK_CONCURRENCY_CONFLICT and changes nothing', () => {
      const mod = arrange();
      inUse = true;

      expect(() => service.remove(serverRow(), mod)).toThrow(
        expect.objectContaining({ statusCode: 409, errorCode: 'TASK_CONCURRENCY_CONFLICT' }),
      );
      expect(dbInstance.db.select().from(serverMods).all()).toHaveLength(1);
      expect(fs.lstatSync(linkPath()).isSymbolicLink()).toBe(true);
      expect(fs.existsSync(path.join(itemDir(), 'file.txt'))).toBe(true);
    });

    it('refuses to disable the mod using 409 TASK_CONCURRENCY_CONFLICT and keeps it enabled', () => {
      const mod = arrange();
      inUse = true;

      expect(() => service.update(serverRow(), mod, { enabled: false })).toThrow(
        expect.objectContaining({ statusCode: 409, errorCode: 'TASK_CONCURRENCY_CONFLICT' }),
      );
      expect(dbInstance.db.select().from(serverMods).get()?.enabled).toBe(true);
    });

    it('refuses to enable a disabled mod using 409 TASK_CONCURRENCY_CONFLICT', () => {
      arrange();
      dbInstance.db.update(serverMods).set({ enabled: false }).run();
      const mod = dbInstance.db.select().from(serverMods).get() as ServerMod;
      inUse = true;

      expect(() => service.update(serverRow(), mod, { enabled: true })).toThrow(
        expect.objectContaining({ statusCode: 409, errorCode: 'TASK_CONCURRENCY_CONFLICT' }),
      );
      expect(dbInstance.db.select().from(serverMods).get()?.enabled).toBe(false);
    });

    it('still updates other fields while the id is in use', () => {
      const mod = arrange();
      inUse = true;

      service.update(serverRow(), mod, { name: 'Renamed' });

      expect(dbInstance.db.select().from(serverMods).get()?.name).toBe('Renamed');
    });

    it('allows toggling enabled once the id is no longer in use', () => {
      const mod = arrange();
      inUse = false;

      service.update(serverRow(), mod, { enabled: false });

      expect(dbInstance.db.select().from(serverMods).get()?.enabled).toBe(false);
    });

    it('allows delete with cache once the id is no longer in use', () => {
      const mod = arrange();
      inUse = false;

      service.remove(serverRow(), mod, { deleteCache: true });

      expect(dbInstance.db.select().from(serverMods).all()).toHaveLength(0);
      expect(fs.existsSync(itemDir())).toBe(false);
    });
  });

  describe('purge', () => {
    it('deletes the plain cached item directory when no server references it', () => {
      makeItem(itemDir());
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);

      service.remove(serverRow(), mod, { deleteCache: true });

      expect(fs.existsSync(itemDir())).toBe(false);
    });

    it('keeps the cache when another server still references the workshop id', () => {
      makeItem(itemDir());
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);
      seedMod(OTHER_MOD_ID, OTHER_SERVER_ID, FOLDER);

      service.remove(serverRow(), mod, { deleteCache: true });

      expect(fs.existsSync(path.join(itemDir(), 'file.txt'))).toBe(true);
    });

    it('keeps the cache when delete is requested without deleteCache', () => {
      makeItem(itemDir());
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);

      service.remove(serverRow(), mod);

      expect(fs.existsSync(path.join(itemDir(), 'file.txt'))).toBe(true);
    });

    it('does not follow the item directory when it is a link to an outside directory', () => {
      const outside = path.join(tmp, 'outside');
      makeItem(outside);
      fs.mkdirSync(contentDir(), { recursive: true });
      makeDirLink(outside, itemDir());
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);

      expect(() => service.remove(serverRow(), mod, { deleteCache: true })).not.toThrow();

      expect(fs.existsSync(path.join(outside, 'file.txt'))).toBe(true);
      expect(dbInstance.db.select().from(serverMods).all()).toHaveLength(0);
    });

    it('does not follow a link between the workshop root and the item directory', () => {
      const outside = path.join(tmp, 'outside-content');
      makeItem(path.join(outside, WORKSHOP_ID));
      fs.mkdirSync(path.dirname(contentDir()), { recursive: true });
      makeDirLink(outside, contentDir());
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);

      expect(() => service.remove(serverRow(), mod, { deleteCache: true })).not.toThrow();

      expect(fs.existsSync(path.join(outside, WORKSHOP_ID, 'file.txt'))).toBe(true);
    });

    it('does not follow a linked first segment below the workshop root', () => {
      const outside = path.join(tmp, 'outside-steamapps');
      makeItem(path.join(outside, 'workshop', 'content', '221100', WORKSHOP_ID));
      makeDirLink(outside, path.join(workshopRoot, 'steamapps'));
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);

      expect(() => service.remove(serverRow(), mod, { deleteCache: true })).not.toThrow();

      expect(
        fs.existsSync(path.join(outside, 'workshop', 'content', '221100', WORKSHOP_ID, 'file.txt')),
      ).toBe(true);
    });

    it('does not delete a directory outside the workshop root when the stored workshop id climbs out of it', () => {
      const outside = path.join(tmp, 'outside');
      makeItem(outside);
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER, '../../../../../outside');

      expect(() => service.remove(serverRow(), mod, { deleteCache: true })).not.toThrow();

      expect(fs.existsSync(path.join(outside, 'file.txt'))).toBe(true);
      expect(dbInstance.db.select().from(serverMods).all()).toHaveLength(0);
    });

    it('does not throw when the cache directory does not exist', () => {
      const mod = seedMod(MOD_ID, SERVER_ID, FOLDER);

      expect(() => service.remove(serverRow(), mod, { deleteCache: true })).not.toThrow();
    });
  });
});
