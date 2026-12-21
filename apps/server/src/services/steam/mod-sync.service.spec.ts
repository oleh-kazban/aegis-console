import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  initDatabase,
  type Server,
  type ServerMod,
  serverMods,
  servers,
  steamSettings,
} from '@aegis/database';

import { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import { ModSyncService } from './mod-sync.service';
import { SteamHealthService } from './steam-health.service';
import type { SteamRunnerService } from './steam-runner.service';

describe('ModSyncService', () => {
  let tmpDir: string;
  let installPath: string;
  let workshopPath: string;
  let steamCmdBin: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-sync-'));
    installPath = path.join(tmpDir, 'server');
    workshopPath = path.join(tmpDir, 'workshop');
    steamCmdBin = path.join(tmpDir, 'steamcmd.exe');
    fs.mkdirSync(installPath, { recursive: true });
    fs.mkdirSync(workshopPath, { recursive: true });
    fs.writeFileSync(steamCmdBin, 'fake', { mode: 0o755 });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('downloads a Workshop mod, creates link, copies .bikey, and updates synced timestamps', async () => {
    const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    try {
      const now = new Date();
      dbInst.db
        .update(steamSettings)
        .set({ steamCmdPath: steamCmdBin, steamWorkshopPath: workshopPath, updatedAt: now })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const server: Server = dbInst.db
        .insert(servers)
        .values({
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Chernarus',
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const mod: ServerMod = dbInst.db
        .insert(serverMods)
        .values({
          id: '00000000-0000-4000-8000-000000000011',
          serverId: server.id,
          sourceType: 'workshop',
          loadTarget: 'client_server',
          workshopId: '1559212036',
          folderName: '@CF',
          name: 'CF',
          enabled: true,
          loadOrder: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const fakeRunner = {
        runSession: vi.fn(async ({ onLine }: { onLine?: (l: string) => void }) => {
          const contentDir = path.join(
            workshopPath,
            'steamapps',
            'workshop',
            'content',
            '221100',
            '1559212036',
          );
          fs.mkdirSync(path.join(contentDir, 'keys'), { recursive: true });
          fs.writeFileSync(path.join(contentDir, 'meta.cpp'), 'publishedid = 1559212036;\n');
          fs.writeFileSync(path.join(contentDir, 'keys', 'cf.bikey'), 'CF_KEY');
          onLine?.('Downloading item 1559212036 ...');
          onLine?.(`Success. Downloaded item 1559212036 to "${contentDir}"`);
          return { code: 0, output: '', cancelled: false, stalled: false };
        }),
      } as unknown as SteamRunnerService;

      const steamHealth = new SteamHealthService(dbInst.db, 'win32');
      const taskRegistry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const service = new ModSyncService({
        db: dbInst.db,
        steamHealth,
        taskRegistry,
        runner: fakeRunner,
      });

      const task = await service.downloadMod(server, mod);
      await new Promise(resolve => setTimeout(resolve, 30));

      expect(taskRegistry.get(task.id)?.state).toBe('succeeded');
      expect(fs.lstatSync(path.join(installPath, '@CF')).isSymbolicLink()).toBe(true);
      expect(fs.existsSync(path.join(installPath, 'keys', 'cf.bikey'))).toBe(true);

      const refreshed = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(refreshed?.lastSyncedAt).not.toBeNull();
    } finally {
      dbInst.close();
    }
  });

  it('refuses to update a shared Workshop mod when another active server uses it', async () => {
    const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    try {
      const now = new Date();
      dbInst.db
        .update(steamSettings)
        .set({ steamCmdPath: steamCmdBin, steamWorkshopPath: workshopPath, updatedAt: now })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const stoppedServer = dbInst.db
        .insert(servers)
        .values({
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Staging',
          status: 'stopped',
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const runningServer = dbInst.db
        .insert(servers)
        .values({
          id: '00000000-0000-4000-8000-000000000002',
          name: 'Production',
          status: 'running',
          installPath: path.join(tmpDir, 'prod'),
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          gamePort: 2402,
          queryPort: 27116,
          rconPort: 2410,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const mod = dbInst.db
        .insert(serverMods)
        .values({
          id: '00000000-0000-4000-8000-000000000011',
          serverId: stoppedServer.id,
          sourceType: 'workshop',
          loadTarget: 'client_server',
          workshopId: '1559212036',
          folderName: '@CF',
          name: 'CF',
          enabled: true,
          loadOrder: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      dbInst.db
        .insert(serverMods)
        .values({
          id: '00000000-0000-4000-8000-000000000012',
          serverId: runningServer.id,
          sourceType: 'workshop',
          loadTarget: 'client_server',
          workshopId: '1559212036',
          folderName: '@CF',
          name: 'CF',
          enabled: true,
          loadOrder: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const service = new ModSyncService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry: new BackgroundTaskRegistry({ broadcast: vi.fn() }),
      });

      await expect(service.downloadMod(stoppedServer, mod)).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
      });
    } finally {
      dbInst.close();
    }
  });
});
