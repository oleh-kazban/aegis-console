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
        isBusy: () => false,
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

  describe('task outcome', () => {
    type RunResult = {
      code: number | null;
      output: string;
      cancelled: boolean;
      stalled: boolean;
      loginFailure?: 'STEAM_PASSWORD_REJECTED' | 'STEAM_LOGIN_FAILED';
      loginFailureReason?: string;
    };
    const IDS = ['1559212036', '1564026768'];
    const NAMES = ['CF', 'Expansion'];

    async function runTask(opts: {
      action: 'download' | 'verify';
      modCount: 1 | 2;
      lines: string[];
      result: Partial<RunResult>;
    }) {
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
        const mods: ServerMod[] = [];
        for (let i = 0; i < opts.modCount; i++) {
          mods.push(
            dbInst.db
              .insert(serverMods)
              .values({
                id: `00000000-0000-4000-8000-00000000001${i}`,
                serverId: server.id,
                sourceType: 'workshop',
                loadTarget: 'client_server',
                workshopId: IDS[i],
                folderName: `@${NAMES[i]}`,
                name: NAMES[i],
                enabled: true,
                loadOrder: i,
                createdAt: now,
                updatedAt: now,
              })
              .returning()
              .get(),
          );
          fs.mkdirSync(
            path.join(workshopPath, 'steamapps', 'workshop', 'content', '221100', IDS[i]),
            { recursive: true },
          );
        }
        const runner = {
          isBusy: () => false,
          runSession: vi.fn(async ({ onLine }: { onLine?: (l: string) => void }) => {
            for (const l of opts.lines) onLine?.(l);
            return { code: 0, output: '', cancelled: false, stalled: false, ...opts.result };
          }),
        } as unknown as SteamRunnerService;
        const taskRegistry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
        const service = new ModSyncService({
          db: dbInst.db,
          steamHealth: new SteamHealthService(dbInst.db, 'win32'),
          taskRegistry,
          runner,
        });
        let task;
        if (opts.action === 'verify') {
          task = await service.verifyMods(server, {});
        } else if (opts.modCount === 1) {
          task = await service.downloadMod(server, mods[0]);
        } else {
          task = await service.downloadBatch(server, {
            scope: 'selected',
            modIds: mods.map(m => m.id),
          });
        }
        await vi.waitFor(() => expect(taskRegistry.get(task.id)?.state).not.toBe('running'));
        return taskRegistry.get(task.id);
      } finally {
        dbInst.close();
      }
    }

    const ok = (i: number) => `Success. Downloaded item ${IDS[i]} to "x"`;
    const err = (i: number) => `ERROR! Download item ${IDS[i]} failed (Timeout).`;

    for (const action of ['download', 'verify'] as const) {
      const past = action === 'verify' ? 'verified' : 'installed';

      describe(action, () => {
        it('fails the task naming the exit code when SteamCMD exits non-zero with no result line (single mod)', async () => {
          const t = await runTask({ action, modCount: 1, lines: [], result: { code: 8 } });
          expect(t).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
          expect(t?.partial).toBeUndefined();
          expect(t?.message).toContain('CF (SteamCMD exited with code 8)');
        });

        it('reports a partial outcome naming the exit code for the mod without a result (batch)', async () => {
          const t = await runTask({ action, modCount: 2, lines: [ok(0)], result: { code: 8 } });
          expect(t).toMatchObject({ state: 'succeeded', partial: true });
          expect(t?.message).toBe(`1/2 mods ${past}; 1 failed (Expansion).`);
        });

        it('fails the task when SteamCMD exits 0 but no mod has a result line', async () => {
          const t = await runTask({ action, modCount: 2, lines: [], result: { code: 0 } });
          expect(t).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
          expect(t?.message).toContain('CF (no result from SteamCMD)');
          expect(t?.message).toContain('Expansion (no result from SteamCMD)');
        });

        it('reports a partial outcome when SteamCMD exits 0 and one mod has no result line', async () => {
          const t = await runTask({ action, modCount: 2, lines: [ok(1)], result: { code: 0 } });
          expect(t?.partial).toBe(true);
          expect(t?.message).toBe(`1/2 mods ${past}; 1 failed (CF).`);
        });

        it('reports a partial outcome when one mod has an error line and the other succeeds', async () => {
          const t = await runTask({ action, modCount: 2, lines: [ok(0), err(1)], result: {} });
          expect(t?.partial).toBe(true);
          expect(t?.message).toBe(`1/2 mods ${past}; 1 failed (Expansion).`);
        });

        it('succeeds with the normal message when every mod succeeded even if SteamCMD exited non-zero', async () => {
          const t = await runTask({
            action,
            modCount: 2,
            lines: [ok(0), ok(1)],
            result: { code: 8 },
          });
          expect(t).toMatchObject({ state: 'succeeded', errorCode: null });
          expect(t?.partial).toBeUndefined();
          expect(t?.message).toBe(
            action === 'verify'
              ? '2 mods verified and repaired.'
              : '2 mods downloaded, linked, and keys synced.',
          );
        });

        it('uses the singular message for a single successful mod', async () => {
          const t = await runTask({ action, modCount: 1, lines: [ok(0)], result: { code: 0 } });
          expect(t?.message).toBe(
            action === 'verify'
              ? '1 mod verified and repaired.'
              : '1 mod downloaded, linked, and keys synced.',
          );
        });

        it.each([1, 2] as const)(
          'registers the workshop ids of %i mod(s) so servers using them cannot start',
          async modCount => {
            const spy = vi.spyOn(BackgroundTaskRegistry.prototype, 'startSteamCmdTask');
            try {
              await runTask({ action, modCount, lines: [], result: { code: 0 } });
              expect(spy).toHaveBeenCalledWith(
                expect.objectContaining({ workshopIds: IDS.slice(0, modCount) }),
              );
            } finally {
              spy.mockRestore();
            }
          },
        );

        it('keeps the cancelled outcome', async () => {
          const t = await runTask({
            action,
            modCount: 1,
            lines: [],
            result: { cancelled: true, code: 1 },
          });
          expect(t).toMatchObject({ state: 'succeeded', message: 'Mod sync cancelled.' });
        });

        it('keeps the stalled outcome as 504 STEAM_LOGIN_FAILED', async () => {
          const t = await runTask({
            action,
            modCount: 1,
            lines: [],
            result: { stalled: true, code: 1 },
          });
          expect(t).toMatchObject({ state: 'failed', errorCode: 'STEAM_LOGIN_FAILED' });
          expect(t?.message).toBe('SteamCMD stalled without output.');
        });

        it('keeps the login failure code and reason', async () => {
          const t = await runTask({
            action,
            modCount: 1,
            lines: [],
            result: {
              loginFailure: 'STEAM_PASSWORD_REJECTED',
              loginFailureReason: 'Bad password',
              code: 5,
            },
          });
          expect(t).toMatchObject({
            state: 'failed',
            errorCode: 'STEAM_PASSWORD_REJECTED',
            message: 'Bad password',
          });
        });
      });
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

  describe('targeting, preconditions and session callbacks', () => {
    const NOW = new Date('2026-11-01T10:00:00.000Z');
    const LATER = new Date('2026-11-05T10:00:00.000Z');
    const SERVER_ID = '00000000-0000-4000-8000-000000000001';
    const modId = (n: number) => `00000000-0000-4000-8000-00000000002${n}`;

    function harness(opts: { workshopPath?: string | null; serverStatus?: Server['status'] } = {}) {
      const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
      dbInst.db
        .update(steamSettings)
        .set({
          steamCmdPath: steamCmdBin,
          steamWorkshopPath: opts.workshopPath === undefined ? workshopPath : opts.workshopPath,
          updatedAt: NOW,
        })
        .where(eq(steamSettings.id, 'default'))
        .run();
      const server: Server = dbInst.db
        .insert(servers)
        .values({
          id: SERVER_ID,
          name: 'Chernarus',
          status: opts.serverStatus ?? 'stopped',
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: NOW,
          updatedAt: NOW,
        })
        .returning()
        .get();
      const addMod = (n: number, overrides: Partial<typeof serverMods.$inferInsert> = {}) =>
        dbInst.db
          .insert(serverMods)
          .values({
            id: modId(n),
            serverId: SERVER_ID,
            sourceType: 'workshop',
            loadTarget: 'client_server',
            workshopId: `${n}00`,
            folderName: `@Mod${n}`,
            name: `Mod ${n}`,
            enabled: true,
            loadOrder: n,
            createdAt: NOW,
            updatedAt: NOW,
            ...overrides,
          })
          .returning()
          .get() as ServerMod;
      const sessions: { commands: string[] }[] = [];
      const busy = { value: false };
      const runner = {
        isBusy: () => busy.value,
        runSession: vi.fn(
          async (args: {
            commands: string[];
            onStatusChange?: (status: 'AUTHENTICATED') => void;
            onLine?: (line: string) => void;
          }) => {
            sessions.push({ commands: args.commands });
            args.onStatusChange?.('AUTHENTICATED');
            return { code: 0, output: '', cancelled: false, stalled: false };
          },
        ),
      } as unknown as SteamRunnerService;
      const taskRegistry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const service = new ModSyncService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry,
        runner,
      });
      return { dbInst, server, addMod, service, sessions, taskRegistry, runner, busy };
    }

    const mount = (folder: string) =>
      fs.mkdirSync(path.join(installPath, folder), { recursive: true });

    it('refuses to download a local mod with 400 VALIDATION_FAILED and starts no task', async () => {
      const { dbInst, server, addMod, service, runner } = harness();
      try {
        const local = addMod(1, { sourceType: 'local', workshopId: null });

        await expect(service.downloadMod(server, local)).rejects.toMatchObject({
          statusCode: 400,
          errorCode: 'VALIDATION_FAILED',
        });
        expect(runner.runSession).not.toHaveBeenCalled();
      } finally {
        dbInst.close();
      }
    });

    it('downloads only the missing and outdated mods when no scope selection is given', async () => {
      const { dbInst, server, addMod, service, sessions, taskRegistry } = harness();
      try {
        addMod(1, { syncedWorkshopUpdatedAt: NOW, remoteUpdatedAt: NOW }); // up to date
        addMod(2, { syncedWorkshopUpdatedAt: NOW, remoteUpdatedAt: NOW }); // not mounted
        addMod(3, { syncedWorkshopUpdatedAt: NOW, remoteUpdatedAt: LATER }); // newer remote
        addMod(4, { syncedWorkshopUpdatedAt: null }); // never synced
        addMod(5, { sourceType: 'local', workshopId: null }); // not a workshop mod
        mount('@Mod1');
        mount('@Mod3');
        mount('@Mod4');

        const task = await service.downloadBatch(server, { scope: 'missing_and_outdated' });
        await vi.waitFor(() => expect(taskRegistry.get(task.id)?.state).not.toBe('running'));

        expect(sessions).toHaveLength(1);
        expect(
          sessions[0].commands.filter((_, i) => i % 3 === 2).sort((a, b) => a.localeCompare(b)),
        ).toEqual(['200', '300', '400']);
      } finally {
        dbInst.close();
      }
    });

    it('refuses with 400 when no mod is missing or outdated', async () => {
      const { dbInst, server, addMod, service, runner } = harness();
      try {
        addMod(1, { syncedWorkshopUpdatedAt: NOW, remoteUpdatedAt: NOW });
        mount('@Mod1');

        await expect(
          service.downloadBatch(server, { scope: 'missing_and_outdated' }),
        ).rejects.toMatchObject({ statusCode: 400, errorCode: 'VALIDATION_FAILED' });
        expect(runner.runSession).not.toHaveBeenCalled();
      } finally {
        dbInst.close();
      }
    });

    it('refuses to verify a selected mod that is not a Workshop mod', async () => {
      const { dbInst, server, addMod, service } = harness();
      try {
        const local = addMod(1, { sourceType: 'local', workshopId: null });

        await expect(service.verifyMods(server, { modId: local.id })).rejects.toMatchObject({
          statusCode: 400,
          message: 'Selected mod is not a Steam Workshop mod.',
        });
      } finally {
        dbInst.close();
      }
    });

    it('refuses to verify all when no enabled Workshop mod exists', async () => {
      const { dbInst, server, addMod, service } = harness();
      try {
        addMod(1, { enabled: false });

        await expect(service.verifyMods(server, {})).rejects.toMatchObject({
          statusCode: 400,
          message: 'No enabled Steam Workshop mods to verify.',
        });
      } finally {
        dbInst.close();
      }
    });

    it('refuses with 409 SERVER_RUNNING_CONFIG_LOCKED while the server itself is active', async () => {
      const { dbInst, server, addMod, service, runner } = harness({ serverStatus: 'running' });
      try {
        const mod = addMod(1);

        await expect(service.downloadMod(server, mod)).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
        });
        expect(runner.runSession).not.toHaveBeenCalled();
      } finally {
        dbInst.close();
      }
    });

    it('refuses with 409 STEAM_WORKSHOP_PATH_NOT_CONFIGURED when no staging path is set', async () => {
      const { dbInst, server, addMod, service, runner } = harness({ workshopPath: null });
      try {
        const mod = addMod(1);

        await expect(service.downloadMod(server, mod)).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'STEAM_WORKSHOP_PATH_NOT_CONFIGURED',
        });
        expect(runner.runSession).not.toHaveBeenCalled();
      } finally {
        dbInst.close();
      }
    });

    it('persists the session status that SteamCMD reports during the download', async () => {
      const { dbInst, server, addMod, service, taskRegistry } = harness();
      try {
        const task = await service.downloadMod(server, addMod(1));
        await vi.waitFor(() => expect(taskRegistry.get(task.id)?.state).not.toBe('running'));

        const row = dbInst.db
          .select()
          .from(steamSettings)
          .where(eq(steamSettings.id, 'default'))
          .get();
        expect(row?.sessionStatus).toBe('AUTHENTICATED');
      } finally {
        dbInst.close();
      }
    });

    it('reports a mod whose downloaded content cannot be linked as failed instead of installed', async () => {
      const { dbInst, server, addMod, service, taskRegistry, runner } = harness();
      try {
        const mod = addMod(1);
        vi.mocked(runner.runSession).mockImplementationOnce(async ({ onLine }) => {
          // Steam reports success but the content folder was never written.
          onLine?.('Success. Downloaded item 100 to "x"');
          return { code: 0, output: '', cancelled: false, stalled: false };
        });

        const task = await service.downloadMod(server, mod);
        await vi.waitFor(() => expect(taskRegistry.get(task.id)?.state).not.toBe('running'));

        const done = taskRegistry.get(task.id);
        expect(done).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
        expect(done?.message).toContain('Mod 1 (');
        expect(fs.existsSync(path.join(installPath, '@Mod1'))).toBe(false);
      } finally {
        dbInst.close();
      }
    });

    for (const action of ['download', 'verify'] as const) {
      it(`reports a partial outcome when only one of two mods can be linked (${action})`, async () => {
        const { dbInst, server, addMod, service, taskRegistry, runner } = harness();
        try {
          const linked = addMod(1);
          const unlinked = addMod(2);
          vi.mocked(runner.runSession).mockImplementationOnce(async ({ onLine }) => {
            // Both report success, but only mod 1 has content on disk.
            fs.mkdirSync(
              path.join(workshopPath, 'steamapps', 'workshop', 'content', '221100', '100'),
              { recursive: true },
            );
            onLine?.('Success. Downloaded item 100 to "x"');
            onLine?.('Success. Downloaded item 200 to "x"');
            return { code: 0, output: '', cancelled: false, stalled: false };
          });

          const task =
            action === 'verify'
              ? await service.verifyMods(server, {})
              : await service.downloadBatch(server, {
                  scope: 'selected',
                  modIds: [linked.id, unlinked.id],
                });
          await vi.waitFor(() => expect(taskRegistry.get(task.id)?.state).not.toBe('running'));

          const done = taskRegistry.get(task.id);
          const past = action === 'verify' ? 'verified' : 'installed';
          expect(done).toMatchObject({ state: 'succeeded', partial: true });
          expect(done?.message).toBe(`1/2 mods ${past}; 1 failed (Mod 2).`);
          expect(fs.lstatSync(path.join(installPath, '@Mod1')).isSymbolicLink()).toBe(true);
          expect(fs.existsSync(path.join(installPath, '@Mod2'))).toBe(false);
        } finally {
          dbInst.close();
        }
      });
    }

    describe('start guard and finalize re-read', () => {
      const setActive = (dbInst: ReturnType<typeof initDatabase>, status: Server['status']) =>
        dbInst.db.update(servers).set({ status }).where(eq(servers.id, SERVER_ID)).run();
      const starters = {
        download: (service: ModSyncService, server: Server, mod: ServerMod) =>
          service.downloadMod(server, mod),
        batch: (service: ModSyncService, server: Server, mod: ServerMod) =>
          service.downloadBatch(server, { scope: 'selected', modIds: [mod.id] }),
        verify: (service: ModSyncService, server: Server) => service.verifyMods(server, {}),
      };

      for (const [name, start] of Object.entries(starters)) {
        it(`refuses ${name} with 409 SERVER_RUNNING_CONFIG_LOCKED when the server became active during the health check`, async () => {
          const { dbInst, server, addMod, service, runner, taskRegistry } = harness();
          try {
            const mod = addMod(1);
            // The route's server row is stale: the health check awaited while the server started.
            vi.spyOn(SteamHealthService.prototype, 'assertReady').mockImplementationOnce(
              async () => {
                setActive(dbInst, 'starting');
              },
            );

            await expect(start(service, server, mod)).rejects.toMatchObject({
              statusCode: 409,
              errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
            });
            expect(runner.runSession).not.toHaveBeenCalled();
            expect(taskRegistry.list()).toHaveLength(0);
          } finally {
            vi.restoreAllMocks();
            dbInst.close();
          }
        });

        it(`refuses ${name} with 409 TASK_CONCURRENCY_CONFLICT while the runner is busy`, async () => {
          const { dbInst, server, addMod, service, runner, busy, taskRegistry } = harness();
          try {
            const mod = addMod(1);
            busy.value = true;

            await expect(start(service, server, mod)).rejects.toMatchObject({
              statusCode: 409,
              errorCode: 'TASK_CONCURRENCY_CONFLICT',
            });
            expect(runner.runSession).not.toHaveBeenCalled();
            expect(taskRegistry.list()).toHaveLength(0);
          } finally {
            dbInst.close();
          }
        });
      }

      it('refuses with 409 when a sibling server sharing the mod became active after the preconditions, inside the start guard', async () => {
        const { dbInst, server, addMod, service, runner, taskRegistry } = harness();
        try {
          const mod = addMod(1);
          dbInst.db
            .insert(servers)
            .values({
              id: '00000000-0000-4000-8000-000000000002',
              name: 'Sibling',
              status: 'stopped',
              installPath: path.join(tmpDir, 'sibling'),
              profilePath: 'profiles',
              missionPath: 'dayzOffline.chernarusplus',
              gamePort: 2402,
              queryPort: 27116,
              rconPort: 2410,
              createdAt: NOW,
              updatedAt: NOW,
            })
            .run();
          addMod(2, {
            serverId: '00000000-0000-4000-8000-000000000002',
            workshopId: mod.workshopId,
          });
          // assertPreconditions already checked siblings after assertReady, so flip the sibling
          // inside the start guard's runner.isBusy() call: only the guard's own sibling check can catch it.
          vi.spyOn(runner, 'isBusy').mockImplementationOnce(() => {
            dbInst.db
              .update(servers)
              .set({ status: 'running' })
              .where(eq(servers.id, '00000000-0000-4000-8000-000000000002'))
              .run();
            return false;
          });

          await expect(service.downloadMod(server, mod)).rejects.toMatchObject({
            statusCode: 409,
            errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
          });
          expect(runner.runSession).not.toHaveBeenCalled();
          expect(taskRegistry.list()).toHaveLength(0);
        } finally {
          vi.restoreAllMocks();
          dbInst.close();
        }
      });

      async function runFinalize(opts: {
        startEnabled: boolean;
        change: (dbInst: ReturnType<typeof initDatabase>, mod: ServerMod) => void;
      }) {
        const { dbInst, server, addMod, service, runner, taskRegistry } = harness();
        try {
          const mod = addMod(1, { enabled: opts.startEnabled });
          const contentDir = path.join(
            workshopPath,
            'steamapps',
            'workshop',
            'content',
            '221100',
            '100',
          );
          vi.mocked(runner.runSession).mockImplementationOnce(async ({ onLine }) => {
            fs.mkdirSync(path.join(contentDir, 'keys'), { recursive: true });
            fs.writeFileSync(path.join(contentDir, 'keys', 'm1.bikey'), 'KEY');
            opts.change(dbInst, mod);
            onLine?.('Success. Downloaded item 100 to "x"');
            return { code: 0, output: '', cancelled: false, stalled: false };
          });
          const task = await service.downloadMod(server, mod);
          await vi.waitFor(() => expect(taskRegistry.get(task.id)?.state).not.toBe('running'));
          return taskRegistry.get(task.id);
        } finally {
          dbInst.close();
        }
      }

      it('reports a mod deleted during the run as failed with no link and no keys', async () => {
        const t = await runFinalize({
          startEnabled: true,
          change: (dbInst, mod) =>
            dbInst.db.delete(serverMods).where(eq(serverMods.id, mod.id)).run(),
        });

        expect(t).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
        expect(t?.message).toContain('Mod 1 (mod was removed or disabled during the run)');
        expect(fs.existsSync(path.join(installPath, '@Mod1'))).toBe(false);
        expect(fs.existsSync(path.join(installPath, 'keys', 'm1.bikey'))).toBe(false);
      });

      it('reports a mod disabled during the run as failed with no link and no keys', async () => {
        const t = await runFinalize({
          startEnabled: true,
          change: (dbInst, mod) =>
            dbInst.db
              .update(serverMods)
              .set({ enabled: false })
              .where(eq(serverMods.id, mod.id))
              .run(),
        });

        expect(t).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
        expect(t?.message).toContain('Mod 1 (mod was removed or disabled during the run)');
        expect(fs.existsSync(path.join(installPath, '@Mod1'))).toBe(false);
        expect(fs.existsSync(path.join(installPath, 'keys', 'm1.bikey'))).toBe(false);
      });

      it('still links a mod that was already disabled at task start', async () => {
        const t = await runFinalize({ startEnabled: false, change: () => undefined });

        expect(t).toMatchObject({ state: 'succeeded' });
        expect(fs.lstatSync(path.join(installPath, '@Mod1')).isSymbolicLink()).toBe(true);
      });
    });
  });
});
