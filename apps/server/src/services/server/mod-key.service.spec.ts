import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { initDatabase, type Server, type ServerMod, serverMods, servers } from '@aegis/database';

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
});
