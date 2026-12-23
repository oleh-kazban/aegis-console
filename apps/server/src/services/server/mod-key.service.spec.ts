import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  initDatabase,
  type Server,
  type ServerMod,
  serverModKeys,
  serverMods,
  servers,
} from '@aegis/database';

import { ModKeyService } from './mod-key.service';

describe('ModKeyService', () => {
  let tmpDir: string;
  let installPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-keys-'));
    installPath = path.join(tmpDir, 'server');
    fs.mkdirSync(path.join(installPath, 'keys'), { recursive: true });
    // Vanilla key that Aegis must never overwrite or delete
    fs.writeFileSync(path.join(installPath, 'keys', 'dayz.bikey'), 'VANILLA');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('copies bikeys, ref-counts shared keys across enabled mods, and never touches external keys', () => {
    const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    try {
      const now = new Date();
      const server: Server = dbInst.db
        .insert(servers)
        .values({
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Test Server',
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const modA: ServerMod = dbInst.db
        .insert(serverMods)
        .values({
          id: '00000000-0000-4000-8000-000000000011',
          serverId: server.id,
          sourceType: 'workshop',
          loadTarget: 'client_server',
          workshopId: '111',
          folderName: '@ModA',
          name: 'Mod A',
          enabled: true,
          loadOrder: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const modB: ServerMod = dbInst.db
        .insert(serverMods)
        .values({
          id: '00000000-0000-4000-8000-000000000012',
          serverId: server.id,
          sourceType: 'workshop',
          loadTarget: 'client_server',
          workshopId: '222',
          folderName: '@ModB',
          name: 'Mod B',
          enabled: true,
          loadOrder: 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      fs.mkdirSync(path.join(installPath, '@ModA', 'keys'), { recursive: true });
      fs.writeFileSync(path.join(installPath, '@ModA', 'keys', 'shared.bikey'), 'SHARED_KEY');
      fs.writeFileSync(path.join(installPath, '@ModA', 'keys', 'onlyA.bikey'), 'ONLY_A');
      fs.writeFileSync(path.join(installPath, '@ModA', 'keys', 'dayz.bikey'), 'IMPERSONATED');

      fs.mkdirSync(path.join(installPath, '@ModB', 'Key'), { recursive: true });
      fs.writeFileSync(path.join(installPath, '@ModB', 'Key', 'shared.bikey'), 'SHARED_KEY');

      const service = new ModKeyService(dbInst.db);

      const syncA = service.syncModKeys(server, modA);
      expect([...syncA.copied].sort()).toEqual(['onlyA.bikey', 'shared.bikey']);
      expect(syncA.skippedExternal).toEqual(['dayz.bikey']);
      expect(fs.readFileSync(path.join(installPath, 'keys', 'dayz.bikey'), 'utf8')).toBe('VANILLA');

      const syncB = service.syncModKeys(server, modB);
      expect(syncB.copied).toEqual([]); // already copied by ModA and same hash

      // Removing ModA must delete onlyA.bikey, keep shared.bikey (needed by ModB), keep dayz.bikey
      const removedA = service.removeModKeys(server, modA.id);
      expect(removedA).toEqual(['onlyA.bikey']);
      expect(fs.existsSync(path.join(installPath, 'keys', 'onlyA.bikey'))).toBe(false);
      expect(fs.existsSync(path.join(installPath, 'keys', 'shared.bikey'))).toBe(true);
      expect(fs.existsSync(path.join(installPath, 'keys', 'dayz.bikey'))).toBe(true);

      // Removing ModB now deletes shared.bikey
      const removedB = service.removeModKeys(server, modB.id);
      expect(removedB).toEqual(['shared.bikey']);
      expect(fs.existsSync(path.join(installPath, 'keys', 'shared.bikey'))).toBe(false);
    } finally {
      dbInst.close();
    }
  });

  describe('external key protection', () => {
    function setup() {
      const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
      const now = new Date();
      const server: Server = dbInst.db
        .insert(servers)
        .values({
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Test Server',
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      const addMod = (n: number, enabled = true): ServerMod =>
        dbInst.db
          .insert(serverMods)
          .values({
            id: `00000000-0000-4000-8000-00000000002${n}`,
            serverId: server.id,
            sourceType: 'workshop',
            loadTarget: 'client_server',
            workshopId: `${n}00`,
            folderName: `@Mod${n}`,
            name: `Mod ${n}`,
            enabled,
            loadOrder: n,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
      const writeKey = (n: number, name: string, content: string) => {
        fs.mkdirSync(path.join(installPath, `@Mod${n}`, 'keys'), { recursive: true });
        fs.writeFileSync(path.join(installPath, `@Mod${n}`, 'keys', name), content);
      };
      return { dbInst, server, addMod, writeKey, service: new ModKeyService(dbInst.db) };
    }

    const keyOnDisk = (name: string) =>
      fs.readFileSync(path.join(installPath, 'keys', name), 'utf8');

    it('does not overwrite an external key that has the same name as a mod key', () => {
      const { dbInst, server, addMod, writeKey, service } = setup();
      try {
        const mod = addMod(1);
        writeKey(1, 'dayz.bikey', 'FROM_MOD');

        const summary = service.syncModKeys(server, mod);

        expect(summary.skippedExternal).toEqual(['dayz.bikey']);
        expect(summary.copied).toEqual([]);
        expect(keyOnDisk('dayz.bikey')).toBe('VANILLA');
      } finally {
        dbInst.close();
      }
    });

    it('treats the external key name case-insensitively and does not add a second file', () => {
      const { dbInst, server, addMod, writeKey, service } = setup();
      try {
        const mod = addMod(1);
        writeKey(1, 'DayZ.BiKey', 'FROM_MOD');

        const summary = service.syncModKeys(server, mod);

        expect(summary.copied).toEqual([]);
        expect(keyOnDisk('dayz.bikey')).toBe('VANILLA');
        expect(fs.readdirSync(path.join(installPath, 'keys'))).toEqual(['dayz.bikey']);
      } finally {
        dbInst.close();
      }
    });

    it('updates a ledger-owned key at its existing on-disk casing without adding a second file', () => {
      const { dbInst, server, addMod, writeKey, service } = setup();
      try {
        const mod = addMod(1);
        writeKey(1, 'own.bikey', 'V1');
        service.syncModKeys(server, mod);
        fs.renameSync(
          path.join(installPath, 'keys', 'own.bikey'),
          path.join(installPath, 'keys', 'OWN.BIKEY'),
        );
        writeKey(1, 'own.bikey', 'V2');

        const summary = service.syncModKeys(server, mod);

        expect(summary.copied).toEqual(['own.bikey']);
        expect(fs.readdirSync(path.join(installPath, 'keys')).sort()).toEqual([
          'OWN.BIKEY',
          'dayz.bikey',
        ]);
        expect(keyOnDisk('OWN.BIKEY')).toBe('V2');
      } finally {
        dbInst.close();
      }
    });

    it('copies the mod key under its own name when the keys directory listing fails', () => {
      const { dbInst, server, addMod, writeKey, service } = setup();
      const realReaddir = fs.readdirSync.bind(fs);
      try {
        const mod = addMod(1);
        writeKey(1, 'fresh.bikey', 'FRESH');
        vi.spyOn(fs, 'readdirSync').mockImplementation(((dir: fs.PathLike, ...rest: unknown[]) => {
          if (
            path.basename(String(dir)) === 'keys' &&
            path.basename(path.dirname(String(dir))) === 'server'
          ) {
            throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
          }
          return (realReaddir as (...a: unknown[]) => unknown)(dir, ...rest);
        }) as typeof fs.readdirSync);

        const summary = service.syncModKeys(server, mod);

        expect(summary.copied).toEqual(['fresh.bikey']);
        expect(keyOnDisk('fresh.bikey')).toBe('FRESH');
      } finally {
        vi.restoreAllMocks();
        dbInst.close();
      }
    });

    it('never deletes an external key when the mod is removed or its key disappears', () => {
      const { dbInst, server, addMod, writeKey, service } = setup();
      try {
        const mod = addMod(1);
        writeKey(1, 'dayz.bikey', 'FROM_MOD');
        writeKey(1, 'own.bikey', 'OWN');
        service.syncModKeys(server, mod);

        fs.rmSync(path.join(installPath, '@Mod1', 'keys', 'dayz.bikey'));
        const resync = service.syncModKeys(server, mod);
        const removed = service.removeModKeys(server, mod.id);

        expect(resync.removed).toEqual([]);
        expect(removed).toEqual(['own.bikey']);
        expect(keyOnDisk('dayz.bikey')).toBe('VANILLA');
        expect(fs.existsSync(path.join(installPath, 'keys', 'own.bikey'))).toBe(false);
      } finally {
        dbInst.close();
      }
    });

    it('never deletes an operator key that Aegis did not copy, even for a mod with no ledger rows', () => {
      const { dbInst, server, addMod, service } = setup();
      try {
        const mod = addMod(1);
        fs.writeFileSync(path.join(installPath, 'keys', 'operator.bikey'), 'OPERATOR');

        expect(service.removeModKeys(server, mod.id)).toEqual([]);
        expect(keyOnDisk('operator.bikey')).toBe('OPERATOR');
        expect(keyOnDisk('dayz.bikey')).toBe('VANILLA');
      } finally {
        dbInst.close();
      }
    });

    it('keeps a key still referenced by another enabled mod when one mod is removed', () => {
      const { dbInst, server, addMod, writeKey, service } = setup();
      try {
        const modA = addMod(1);
        const modB = addMod(2);
        writeKey(1, 'shared.bikey', 'SHARED');
        writeKey(2, 'shared.bikey', 'SHARED');
        service.syncModKeys(server, modA);
        service.syncModKeys(server, modB);

        expect(service.removeModKeys(server, modA.id)).toEqual([]);
        expect(keyOnDisk('shared.bikey')).toBe('SHARED');
        expect(service.getTrackedKeyMapForServer(server.id).get(modB.id)).toEqual(['shared.bikey']);
      } finally {
        dbInst.close();
      }
    });

    it('removes a shared key when the only other mod that references it is disabled', () => {
      const { dbInst, server, addMod, writeKey, service } = setup();
      try {
        const modA = addMod(1);
        const modB = addMod(2, false);
        writeKey(1, 'shared.bikey', 'SHARED');
        writeKey(2, 'shared.bikey', 'SHARED');
        service.syncModKeys(server, modA);
        service.syncModKeys(server, modB);

        expect(service.removeModKeys(server, modA.id)).toEqual(['shared.bikey']);
        expect(fs.existsSync(path.join(installPath, 'keys', 'shared.bikey'))).toBe(false);
      } finally {
        dbInst.close();
      }
    });

    describe('guards and cleanup', () => {
      it('copies nothing for a mod without a folder name', () => {
        const { dbInst, server, addMod, service } = setup();
        try {
          const mod = { ...addMod(1), folderName: '  ' };

          expect(service.syncModKeys(server, mod)).toEqual({
            copied: [],
            removed: [],
            skippedExternal: [],
          });
        } finally {
          dbInst.close();
        }
      });

      it('copies nothing when the server install path does not exist', () => {
        const { dbInst, server, addMod, service } = setup();
        try {
          const mod = addMod(1);

          const summary = service.syncModKeys(
            { ...server, installPath: path.join(tmpDir, 'missing') },
            mod,
          );

          expect(summary.copied).toEqual([]);
          expect(fs.existsSync(path.join(tmpDir, 'missing'))).toBe(false);
        } finally {
          dbInst.close();
        }
      });

      it('copies nothing when the mod folder is not mounted', () => {
        const { dbInst, server, addMod, service } = setup();
        try {
          const summary = service.syncModKeys(server, addMod(1));

          expect(summary.copied).toEqual([]);
          expect(fs.readdirSync(path.join(installPath, 'keys'))).toEqual(['dayz.bikey']);
        } finally {
          dbInst.close();
        }
      });

      it('copies nothing when the mod path is a file instead of a folder', () => {
        const { dbInst, server, addMod, service } = setup();
        try {
          fs.writeFileSync(path.join(installPath, '@Mod1'), 'not a folder');

          expect(service.syncModKeys(server, addMod(1)).copied).toEqual([]);
          expect(dbInst.db.select().from(serverModKeys).all()).toEqual([]);
        } finally {
          dbInst.close();
        }
      });

      it('does not write keys when keys/ is a link that leaves the install directory', () => {
        const { dbInst, server, addMod, writeKey, service } = setup();
        try {
          const outside = path.join(tmpDir, 'outside-keys');
          fs.mkdirSync(outside);
          fs.rmSync(path.join(installPath, 'keys'), { recursive: true });
          fs.symlinkSync(outside, path.join(installPath, 'keys'), 'junction');
          writeKey(1, 'own.bikey', 'OWN');

          const summary = service.syncModKeys(server, addMod(1));

          expect(summary.copied).toEqual([]);
          expect(fs.readdirSync(outside)).toEqual([]);
          expect(dbInst.db.select().from(serverModKeys).all()).toEqual([]);
        } finally {
          dbInst.close();
        }
      });

      it('skips a key directory that cannot be read and still copies keys from the others', () => {
        const { dbInst, server, addMod, writeKey, service } = setup();
        const realReaddir = fs.readdirSync.bind(fs);
        try {
          const mod = addMod(1);
          writeKey(1, 'locked.bikey', 'LOCKED');
          fs.mkdirSync(path.join(installPath, '@Mod1', 'key'));
          fs.writeFileSync(path.join(installPath, '@Mod1', 'key', 'open.bikey'), 'OPEN');
          vi.spyOn(fs, 'readdirSync').mockImplementation(((
            dir: fs.PathLike,
            ...rest: unknown[]
          ) => {
            if (path.basename(String(dir)) === 'keys') {
              throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
            }
            return (realReaddir as (...a: unknown[]) => unknown)(dir, ...rest);
          }) as typeof fs.readdirSync);

          const summary = service.syncModKeys(server, mod);

          expect(summary.copied).toEqual(['open.bikey']);
          expect(fs.existsSync(path.join(installPath, 'keys', 'locked.bikey'))).toBe(false);
          expect(keyOnDisk('open.bikey')).toBe('OPEN');
        } finally {
          vi.restoreAllMocks();
          dbInst.close();
        }
      });

      it('removes a key from keys/ when the mod stops shipping it', () => {
        const { dbInst, server, addMod, writeKey, service } = setup();
        try {
          const mod = addMod(1);
          writeKey(1, 'own.bikey', 'OWN');
          writeKey(1, 'keep.bikey', 'KEEP');
          service.syncModKeys(server, mod);

          fs.rmSync(path.join(installPath, '@Mod1', 'keys', 'own.bikey'));
          const resync = service.syncModKeys(server, mod);

          expect(resync.removed).toEqual(['own.bikey']);
          expect(fs.existsSync(path.join(installPath, 'keys', 'own.bikey'))).toBe(false);
          expect(keyOnDisk('keep.bikey')).toBe('KEEP');
          expect(service.getTrackedKeyMapForServer(server.id).get(mod.id)).toEqual(['keep.bikey']);
        } finally {
          dbInst.close();
        }
      });

      it('keeps a key the mod stopped shipping while another enabled mod still needs it', () => {
        const { dbInst, server, addMod, writeKey, service } = setup();
        try {
          const modA = addMod(1);
          const modB = addMod(2);
          writeKey(1, 'shared.bikey', 'SHARED');
          writeKey(2, 'shared.bikey', 'SHARED');
          service.syncModKeys(server, modA);
          service.syncModKeys(server, modB);

          fs.rmSync(path.join(installPath, '@Mod1', 'keys', 'shared.bikey'));
          const resync = service.syncModKeys(server, modA);

          expect(resync.removed).toEqual([]);
          expect(keyOnDisk('shared.bikey')).toBe('SHARED');
          expect(service.getTrackedKeyMapForServer(server.id).has(modA.id)).toBe(false);
        } finally {
          dbInst.close();
        }
      });

      it('never deletes a file outside keys/ when a stored key name climbs out of it', () => {
        const { dbInst, server, addMod, service } = setup();
        try {
          const mod = addMod(1);
          const victim = path.join(installPath, 'victim.bikey');
          fs.writeFileSync(victim, 'VICTIM');
          dbInst.db
            .insert(serverModKeys)
            .values({
              id: '00000000-0000-4000-8000-0000000000aa',
              serverId: server.id,
              modId: mod.id,
              keyFileName: '../victim.bikey',
              keyFileNameLower: '../victim.bikey',
              sourceRelPath: 'keys/x.bikey',
              sha256: 'abc',
              copiedAt: new Date(),
            })
            .run();

          expect(service.removeModKeys(server, mod.id)).toEqual([]);
          expect(fs.readFileSync(victim, 'utf8')).toBe('VICTIM');
        } finally {
          dbInst.close();
        }
      });

      it('does not report a key as removed when the file cannot be deleted', () => {
        const { dbInst, server, addMod, writeKey, service } = setup();
        const unlink = vi.spyOn(fs, 'unlinkSync').mockImplementation(() => {
          throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
        });
        try {
          const mod = addMod(1);
          writeKey(1, 'own.bikey', 'OWN');
          service.syncModKeys(server, mod);

          expect(service.removeModKeys(server, mod.id)).toEqual([]);
          expect(keyOnDisk('own.bikey')).toBe('OWN');
          expect(dbInst.db.select().from(serverModKeys).all()).toEqual([]);
        } finally {
          unlink.mockRestore();
          dbInst.close();
        }
      });
    });
  });
});
