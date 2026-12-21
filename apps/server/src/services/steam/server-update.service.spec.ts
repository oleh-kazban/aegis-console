import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initDatabase, type Server, servers, steamSettings } from '@aegis/database';

import { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import { ServerUpdateService } from './server-update.service';
import { SteamHealthService } from './steam-health.service';
import type { SteamRunnerService } from './steam-runner.service';

describe('ServerUpdateService', () => {
  let tmpDir: string;
  let installPath: string;
  let steamCmdBin: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-server-update-'));
    installPath = path.join(tmpDir, 'server');
    steamCmdBin = path.join(tmpDir, 'steamcmd.exe');
    fs.mkdirSync(path.join(installPath, 'steamapps'), { recursive: true });
    fs.writeFileSync(steamCmdBin, 'fake', { mode: 0o755 });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('compares local appmanifest buildid against SteamCMD app_info_print output', async () => {
    const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    try {
      const now = new Date();
      dbInst.db
        .update(steamSettings)
        .set({ steamCmdPath: steamCmdBin, updatedAt: now })
        .where(eq(steamSettings.id, 'default'))
        .run();

      fs.writeFileSync(
        path.join(installPath, 'steamapps', 'appmanifest_223350.acf'),
        `"AppState" { "buildid" "1000" "LastUpdated" "1734739200" }`,
      );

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

      const fakeRunner = {
        runSession: vi.fn(async () => ({
          code: 0,
          output: `"223350"\n{\n  "depots"\n  {\n    "branches"\n    {\n      "public"\n      {\n        "buildid" "1005"\n      }\n    }\n  }\n}`,
          cancelled: false,
          stalled: false,
        })),
      } as unknown as SteamRunnerService;

      const service = new ServerUpdateService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry: new BackgroundTaskRegistry({ broadcast: vi.fn() }),
        runner: fakeRunner,
      });

      const status = await service.getUpdateStatus(server, { refresh: true });
      expect(status.status).toBe('update_available');
      expect(status.installedBuildId).toBe('1000');
      expect(status.latestBuildId).toBe('1005');
    } finally {
      dbInst.close();
    }
  });

  it('refuses to update or verify while the server is running', async () => {
    const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    try {
      const now = new Date();
      dbInst.db
        .update(steamSettings)
        .set({ steamCmdPath: steamCmdBin, updatedAt: now })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const server: Server = dbInst.db
        .insert(servers)
        .values({
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Chernarus',
          status: 'running',
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const service = new ServerUpdateService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry: new BackgroundTaskRegistry({ broadcast: vi.fn() }),
      });

      await expect(service.startUpdate(server, 'verify')).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
      });
    } finally {
      dbInst.close();
    }
  });
});
