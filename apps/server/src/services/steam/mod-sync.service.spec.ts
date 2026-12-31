import { eq } from 'drizzle-orm';
import { EventEmitter } from 'node:events';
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

import { computeModSyncStatus } from '../server/mod.mapper';
import { ModService } from '../server/mod.service';
import { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import { REASON_TEXT } from './mod-failure';
import { type ModSyncLogger, ModSyncService } from './mod-sync.service';
import { SteamHealthService } from './steam-health.service';
import type { SteamRunnerService } from './steam-runner.service';
import { runSteamCmdSession } from './steamcmd-session';

const mockSpawn = vi.hoisted(() => vi.fn());

// The end-to-end line test runs the real session code against a fake SteamCMD process.
vi.mock('./steamcmd-console', async () => ({
  spawnInConsole: (await import('node:child_process')).spawn,
}));
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: mockSpawn,
}));
vi.mock('./steamcmd-log-tail', () => ({ startSteamCmdLogTail: () => vi.fn() }));

// Slow CI runners need more than the 1 s vi.waitFor default.
const TASK_WAIT = { timeout: 10_000 };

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
        workshop: {
          fetchPublishedFileMetadataMap: async () =>
            new Map([
              [
                '1559212036',
                { title: 'CF', sizeBytes: 1, remoteUpdatedAt: new Date('2026-12-23T18:23:00Z') },
              ],
            ]),
        },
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

  it('stamps a downloaded Workshop mod with the Steam update date so a later check keeps it up to date', async () => {
    const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    try {
      const now = new Date();
      const stale = new Date('2026-10-31T19:32:00Z');
      const steamDate = new Date('2026-12-23T18:23:00Z');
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
          workshopId: '3768585100',
          folderName: '@Outlive',
          name: 'Outlive',
          enabled: true,
          loadOrder: 0,
          remoteUpdatedAt: stale,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      fs.mkdirSync(
        path.join(workshopPath, 'steamapps', 'workshop', 'content', '221100', '3768585100'),
        {
          recursive: true,
        },
      );
      const fetchMetadata = vi.fn(
        async () =>
          new Map([['3768585100', { title: 'Outlive', sizeBytes: 1, remoteUpdatedAt: steamDate }]]),
      );
      const runner = {
        isBusy: () => false,
        runSession: vi.fn(async ({ onLine }: { onLine?: (l: string) => void }) => {
          const contentDir = path.join(
            workshopPath,
            'steamapps',
            'workshop',
            'content',
            '221100',
            '3768585100',
          );
          onLine?.('Downloading item 3768585100 ...');
          onLine?.(`Success. Downloaded item 3768585100 to "${contentDir}"`);
          return { code: 0, output: '', cancelled: false, stalled: false };
        }),
      } as unknown as SteamRunnerService;
      const taskRegistry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const service = new ModSyncService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry,
        runner,
        workshop: { fetchPublishedFileMetadataMap: fetchMetadata },
      });

      await service.downloadMod(server, mod);
      await new Promise(resolve => setTimeout(resolve, 30));

      expect(fetchMetadata).toHaveBeenCalled();
      const after = dbInst.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get();
      expect(after?.remoteUpdatedAt).toEqual(steamDate);
      expect(after?.syncedWorkshopUpdatedAt).toEqual(steamDate);

      const checked = await new ModService({
        db: dbInst.db,
        sqlite: dbInst.sqlite,
        workshop: { fetchPublishedFileMetadataMap: fetchMetadata },
      }).checkUpdates(server);
      expect(checked.mods[0].syncStatus).toBe('up_to_date');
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
        await vi.waitFor(
          () => expect(taskRegistry.get(task.id)?.state).not.toBe('running'),
          TASK_WAIT,
        );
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
          expect(t?.message).toBe(
            `Failed to ${action} mod(s):\n1 mod: SteamCMD exited with code 8 — CF`,
          );
        });

        it('reports a partial outcome naming the exit code for the mod without a result (batch)', async () => {
          const t = await runTask({ action, modCount: 2, lines: [ok(0)], result: { code: 8 } });
          expect(t).toMatchObject({ state: 'succeeded', partial: true });
          expect(t?.message).toBe(
            `1/2 mods ${past}; 1 failed.\n1 mod: SteamCMD exited with code 8 — Expansion`,
          );
        });

        it('fails the task when SteamCMD exits 0 but no mod has a result line', async () => {
          const t = await runTask({ action, modCount: 2, lines: [], result: { code: 0 } });
          expect(t).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
          expect(t?.message).toBe(
            `Failed to ${action} mod(s):\n2 mods: no result from SteamCMD — CF, Expansion`,
          );
        });

        it('reports a partial outcome when SteamCMD exits 0 and one mod has no result line', async () => {
          const t = await runTask({ action, modCount: 2, lines: [ok(1)], result: { code: 0 } });
          expect(t?.partial).toBe(true);
          expect(t?.message).toBe(
            `1/2 mods ${past}; 1 failed.\n1 mod: no result from SteamCMD — CF`,
          );
        });

        it('reports a partial outcome when one mod has an error line and the other succeeds', async () => {
          const t = await runTask({ action, modCount: 2, lines: [ok(0), err(1)], result: {} });
          expect(t?.partial).toBe(true);
          expect(t?.message).toBe(`1/2 mods ${past}; 1 failed.\n1 mod: Timeout — Expansion`);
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

  it('refuses with 409 SERVER_SHARED_MODS_LOCKED naming the other active server that uses the mod', async () => {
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
        errorCode: 'SERVER_SHARED_MODS_LOCKED',
        params: { name: 'Production' },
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

    function harness(
      opts: {
        workshopPath?: string | null;
        serverStatus?: Server['status'];
        logger?: ModSyncLogger;
      } = {},
    ) {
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
      const broadcast = vi.fn();
      const fetchMetadata = vi.fn(
        async (ids: string[]) =>
          new Map(
            ids.map(id => [
              id,
              { title: id, sizeBytes: 1, remoteUpdatedAt: new Date('2026-12-23T18:23:00Z') },
            ]),
          ),
      );
      const taskRegistry = new BackgroundTaskRegistry({ broadcast });
      const service = new ModSyncService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry,
        runner,
        logger: opts.logger,
        workshop: { fetchPublishedFileMetadataMap: fetchMetadata },
      });
      return {
        dbInst,
        server,
        addMod,
        service,
        sessions,
        taskRegistry,
        runner,
        busy,
        broadcast,
        fetchMetadata,
      };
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
        await vi.waitFor(
          () => expect(taskRegistry.get(task.id)?.state).not.toBe('running'),
          TASK_WAIT,
        );

        expect(sessions).toHaveLength(1);
        expect(
          sessions[0].commands.filter((_, i) => i % 3 === 2).sort((a, b) => a.localeCompare(b)),
        ).toEqual(['200', '300', '400']);
      } finally {
        dbInst.close();
      }
    });

    it('treats a real folder as present: skips it unless outdated, and still downloads a missing mod', async () => {
      const { dbInst, server, addMod, service, sessions, taskRegistry } = harness();
      try {
        addMod(1, { syncedWorkshopUpdatedAt: NOW, remoteUpdatedAt: NOW }); // real folder, current
        addMod(2, { syncedWorkshopUpdatedAt: NOW, remoteUpdatedAt: LATER }); // real folder, outdated
        addMod(3, { syncedWorkshopUpdatedAt: NOW, remoteUpdatedAt: NOW }); // nothing on disk
        mount('@Mod1');
        mount('@Mod2');

        const task = await service.downloadBatch(server, { scope: 'missing_and_outdated' });
        await vi.waitFor(
          () => expect(taskRegistry.get(task.id)?.state).not.toBe('running'),
          TASK_WAIT,
        );

        expect(
          sessions[0].commands.filter((_, i) => i % 3 === 2).sort((a, b) => a.localeCompare(b)),
        ).toEqual(['200', '300']);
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

    it('refuses to verify with 409 SERVER_SHARED_MODS_LOCKED while another active server uses the mod', async () => {
      const { dbInst, server, addMod, service, runner } = harness();
      try {
        const mod = addMod(1);
        dbInst.db
          .insert(servers)
          .values({
            id: '00000000-0000-4000-8000-000000000002',
            name: 'Sibling',
            status: 'running',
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

        await expect(service.verifyMods(server, {})).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'SERVER_SHARED_MODS_LOCKED',
          params: { name: 'Sibling' },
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
        await vi.waitFor(
          () => expect(taskRegistry.get(task.id)?.state).not.toBe('running'),
          TASK_WAIT,
        );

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
        await vi.waitFor(
          () => expect(taskRegistry.get(task.id)?.state).not.toBe('running'),
          TASK_WAIT,
        );

        const done = taskRegistry.get(task.id);
        expect(done).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
        expect(done?.message).toMatch(
          /^Failed to download mod\(s\):\n1 mod: the downloaded Workshop content was not found — Mod 1$/,
        );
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
          await vi.waitFor(
            () => expect(taskRegistry.get(task.id)?.state).not.toBe('running'),
            TASK_WAIT,
          );

          const done = taskRegistry.get(task.id);
          const past = action === 'verify' ? 'verified' : 'installed';
          expect(done).toMatchObject({ state: 'succeeded', partial: true });
          expect(done?.message).toBe(
            `1/2 mods ${past}; 1 failed.\n1 mod: the downloaded Workshop content was not found — Mod 2`,
          );
          expect(fs.lstatSync(path.join(installPath, '@Mod1')).isSymbolicLink()).toBe(true);
          expect(fs.existsSync(path.join(installPath, '@Mod2'))).toBe(false);
        } finally {
          dbInst.close();
        }
      });
    }

    describe('failure visibility', () => {
      const okLine = (n: number) => `Success. Downloaded item ${n}00 to "x"`;
      const contentOf = (n: number) =>
        path.join(workshopPath, 'steamapps', 'workshop', 'content', '221100', `${n}00`);
      const makeLogger = () => ({ info: vi.fn(), warn: vi.fn() });

      /** Mods 1..count have Workshop content; those in `real` also have a real folder in the install path. */
      async function runBatch(opts: {
        count: number;
        real?: number[];
        names?: (n: number) => string;
        lines?: string[];
        result?: Record<string, unknown>;
        logger?: ModSyncLogger;
        steamUsername?: string;
        modOverrides?: Partial<typeof serverMods.$inferInsert>;
        onHarness?: (h: ReturnType<typeof harness>) => void;
      }) {
        const h = harness({ logger: opts.logger });
        opts.onHarness?.(h);
        if (opts.steamUsername) {
          h.dbInst.db
            .update(steamSettings)
            .set({ steamUsername: opts.steamUsername })
            .where(eq(steamSettings.id, 'default'))
            .run();
        }
        const mods: ServerMod[] = [];
        for (let n = 1; n <= opts.count; n++) {
          mods.push(
            h.addMod(n, { ...(opts.names ? { name: opts.names(n) } : {}), ...opts.modOverrides }),
          );
          fs.mkdirSync(contentOf(n), { recursive: true });
        }
        for (const n of opts.real ?? []) mount(`@Mod${n}`);
        vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
          for (const l of opts.lines ?? Array.from({ length: opts.count }, (_, i) => okLine(i + 1)))
            onLine?.(l);
          return { code: 0, output: '', cancelled: false, stalled: false, ...opts.result };
        });
        try {
          const started = await h.service.downloadBatch(h.server, {
            scope: 'selected',
            modIds: mods.map(m => m.id),
          });
          await vi.waitFor(
            () => expect(h.taskRegistry.get(started.id)?.state).not.toBe('running'),
            TASK_WAIT,
          );
          const rows = h.dbInst.db.select().from(serverMods).all();
          return { ...h, started, task: h.taskRegistry.get(started.id), mods, rows };
        } finally {
          h.dbInst.close();
        }
      }

      it('finishes every mod when a start and its success arrive joined in one line', async () => {
        const { task } = await runBatch({
          count: 3,
          lines: [1, 2, 3].map(n => `Downloading item ${n}00 ...\r${okLine(n)} (5 bytes)`),
        });

        expect(task).toMatchObject({ state: 'succeeded' });
        expect(task?.partial).toBeFalsy();
        expect(task?.progress.items?.map(i => i.reasonCode)).not.toContain('NO_RESULT');
        expect(task?.progress).toMatchObject({ completedItems: 3, percent: 100 });
      });

      it('finishes a mod from raw SteamCMD chunks split on a lone \\r through the real line splitting', async () => {
        const { task } = await runBatch({
          count: 1,
          onHarness: h => {
            vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
              const child = Object.assign(new EventEmitter(), {
                stdin: Object.assign(new EventEmitter(), { write: vi.fn(), writable: true }),
                stdout: new EventEmitter(),
                stderr: new EventEmitter(),
                kill: vi.fn(),
                pid: 0,
              });
              mockSpawn.mockReturnValue(child);
              const session = runSteamCmdSession({
                binaryPath: 'steamcmd',
                args: [],
                accountSignIn: false,
                onLine,
              });
              child.stdout.emit('data', Buffer.from('Downloading item 100 ...'));
              child.stdout.emit(
                'data',
                Buffer.from('\rSuccess. Downloaded item 100 to "x" (5 bytes) \r\n'),
              );
              child.emit('close', 0);
              const result = await session.done;
              return { code: 0, output: '', cancelled: false, stalled: false, ...result };
            });
          },
        });

        expect(task).toMatchObject({ state: 'succeeded' });
        expect(task?.progress.items?.map(i => i.reasonCode)).not.toContain('NO_RESULT');
        expect(task?.progress).toMatchObject({ completedItems: 1, percent: 100 });
      });

      describe('Steam metadata before the download (AC-1, AC-2)', () => {
        const STALE = new Date('2026-10-31T19:32:00Z');
        const STEAM = new Date('2026-12-23T18:23:00Z');
        const OLD_SYNC = new Date('2026-10-01T00:00:00Z');
        const stale = { remoteUpdatedAt: STALE, syncedWorkshopUpdatedAt: OLD_SYNC };

        it('fetches once for all targets of a batch and stamps each mod from that fetch', async () => {
          const { fetchMetadata, rows, task } = await runBatch({
            count: 3,
            modOverrides: stale,
          });

          expect(fetchMetadata).toHaveBeenCalledTimes(1);
          expect([...(fetchMetadata.mock.calls[0]?.[0] ?? [])].sort()).toEqual([
            '100',
            '200',
            '300',
          ]);
          expect(task?.message ?? '').not.toContain('Warning');
          for (const row of rows) {
            expect(row.remoteUpdatedAt).toEqual(STEAM);
            expect(row.syncedWorkshopUpdatedAt).toEqual(STEAM);
            expect(row.remoteCheckedAt).toBeInstanceOf(Date);
            expect(row.lastSyncedAt).toBeInstanceOf(Date);
            expect(computeModSyncStatus(row)).toBe('up_to_date');
          }
        });

        it('fetches before SteamCMD runs', async () => {
          const order: string[] = [];
          await runBatch({
            count: 1,
            modOverrides: stale,
            onHarness: h => {
              h.fetchMetadata.mockImplementationOnce(async ids => {
                order.push('fetch');
                return new Map(
                  ids.map(id => [id, { title: id, sizeBytes: 1, remoteUpdatedAt: STEAM }]),
                );
              });
              vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
                order.push('steamcmd');
                onLine?.(okLine(1));
                return { code: 0, output: '', cancelled: false, stalled: false };
              });
            },
          });

          expect(order).toEqual(['fetch', 'steamcmd']);
        });

        it('stamps from the fresh Steam date after a verify', async () => {
          const h = harness();
          try {
            const mod = h.addMod(1, stale);
            fs.mkdirSync(contentOf(1), { recursive: true });
            vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
              onLine?.(okLine(1));
              return { code: 0, output: '', cancelled: false, stalled: false };
            });

            const started = await h.service.verifyMods(h.server, { modId: mod.id });
            await vi.waitFor(
              () => expect(h.taskRegistry.get(started.id)?.state).not.toBe('running'),
              TASK_WAIT,
            );

            expect(h.fetchMetadata).toHaveBeenCalledWith(['100']);
            const row = h.dbInst.db
              .select()
              .from(serverMods)
              .where(eq(serverMods.id, mod.id))
              .get();
            expect(row?.remoteUpdatedAt).toEqual(STEAM);
            expect(row?.syncedWorkshopUpdatedAt).toEqual(STEAM);
            expect(row?.remoteCheckedAt).toBeInstanceOf(Date);
          } finally {
            h.dbInst.close();
          }
        });

        it('still downloads but does not mark synced, and warns, when the Steam fetch fails', async () => {
          const { rows, task, runner } = await runBatch({
            count: 2,
            modOverrides: stale,
            onHarness: h => h.fetchMetadata.mockRejectedValueOnce(new Error('Steam down')),
          });

          expect(runner.runSession).toHaveBeenCalledTimes(1);
          expect(task?.message).toContain('Warning');
          for (const row of rows) {
            expect(row.syncedWorkshopUpdatedAt).toEqual(OLD_SYNC);
            expect(row.lastSyncedAt).toBeNull();
            expect(row.remoteUpdatedAt).toEqual(STALE);
            expect(row.remoteCheckedAt).toBeNull();
          }
        });

        it('stamps the mods Steam answered for and leaves an omitted one unsynced, with a warning', async () => {
          const { rows, task } = await runBatch({
            count: 2,
            modOverrides: stale,
            onHarness: h =>
              h.fetchMetadata.mockResolvedValueOnce(
                new Map([['100', { title: 'a', sizeBytes: 1, remoteUpdatedAt: STEAM }]]),
              ),
          });

          const byId = new Map(rows.map(r => [r.workshopId, r]));
          expect(byId.get('100')?.syncedWorkshopUpdatedAt).toEqual(STEAM);
          expect(byId.get('200')?.syncedWorkshopUpdatedAt).toEqual(OLD_SYNC);
          expect(byId.get('200')?.lastSyncedAt).toBeNull();
          expect(task?.message).toContain('Warning');
        });

        it('treats a Steam entry without an update date as not fresh: downloads, warns, stamps nothing', async () => {
          const { rows, task, runner } = await runBatch({
            count: 1,
            modOverrides: stale,
            onHarness: h =>
              h.fetchMetadata.mockResolvedValueOnce(
                new Map([['100', { title: 'a', sizeBytes: 1, remoteUpdatedAt: null }]]),
              ),
          });

          expect(runner.runSession).toHaveBeenCalledTimes(1);
          expect(task?.message).toContain('Warning');
          expect(rows[0]?.syncedWorkshopUpdatedAt).toEqual(OLD_SYNC);
          expect(rows[0]?.lastSyncedAt).toBeNull();
          expect(rows[0]?.remoteUpdatedAt).toEqual(STALE);
          expect(rows[0]?.remoteCheckedAt).toBeInstanceOf(Date);
        });

        it('does not log the Steam error message, only its code', async () => {
          const logger = makeLogger();
          await runBatch({
            count: 1,
            logger,
            onHarness: h =>
              h.fetchMetadata.mockRejectedValueOnce(new Error('GET https://x/?key=SECRET failed')),
          });

          expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('SECRET');
        });
      });

      it('finishes 22 mods whose start and success arrive joined, at 100 percent', async () => {
        const { task } = await runBatch({
          count: 22,
          lines: Array.from(
            { length: 22 },
            (_, i) => `Downloading item ${i + 1}00 ...\r${okLine(i + 1)}`,
          ),
        });

        expect(task).toMatchObject({ state: 'succeeded' });
        expect(task?.partial).toBeFalsy();
        expect(task?.progress).toMatchObject({ completedItems: 22, percent: 100 });
        expect(task?.progress.items?.map(i => i.reasonCode)).not.toContain('NO_RESULT');
      });

      it('settles A and starts B when the start of B follows the success of A in one line', async () => {
        const { task } = await runBatch({
          count: 2,
          lines: [`${okLine(1)}\rDownloading item 200 ...`, okLine(2)],
        });

        expect(task).toMatchObject({ state: 'succeeded' });
        expect(task?.progress).toMatchObject({ completedItems: 2, percent: 100 });
      });

      it('records a failure from an error event joined after a start', async () => {
        const { task } = await runBatch({
          count: 2,
          lines: [
            'Downloading item 100 ...\rERROR! Download item 100 failed (Timeout).',
            okLine(2),
          ],
        });

        expect(task?.progress.items?.[0]).toMatchObject({ outcome: 'failed', reason: 'Timeout' });
        expect(task?.progress).toMatchObject({ completedItems: 2 });
      });

      it('groups real-folder failures by reason with three names and "and N more" (AC-1)', async () => {
        const { task } = await runBatch({ count: 5, real: [2, 3, 4, 5] });

        expect(task).toMatchObject({ state: 'succeeded', partial: true });
        expect(task?.message).toBe(
          `1/5 mods installed; 4 failed.\n4 mods: ${REASON_TEXT.REAL_FOLDER_EXISTS} — Mod 2, Mod 3, Mod 4 and 1 more`,
        );
      });

      it('fails the task with the same grouped lines when every mod hit a real folder (AC-1, AC-5)', async () => {
        const { task } = await runBatch({ count: 2, real: [1, 2] });

        expect(task).toMatchObject({ state: 'failed', errorCode: 'STEAM_WORKSHOP_API_ERROR' });
        expect(task?.message).toBe(
          `Failed to download mod(s):\n2 mods: ${REASON_TEXT.REAL_FOLDER_EXISTS} — Mod 1, Mod 2`,
        );
      });

      it('reports two mods with the same display name as two failures (AC-2)', async () => {
        const { task } = await runBatch({ count: 3, real: [1, 2], names: () => 'Same' });

        expect(task?.message).toBe(
          `1/3 mods installed; 2 failed.\n2 mods: ${REASON_TEXT.REAL_FOLDER_EXISTS} — Same, Same`,
        );
        expect(task?.progress.items?.filter(i => i.outcome === 'failed')).toHaveLength(2);
      });

      it('reports unreported same-named mods separately, keyed by workshop id (AC-2)', async () => {
        const { task } = await runBatch({ count: 2, names: () => 'Same', lines: [], result: {} });

        expect(task?.message).toBe(
          'Failed to download mod(s):\n2 mods: no result from SteamCMD — Same, Same',
        );
      });

      it('publishes per-mod items keyed by workshop id, queued at start and settled at the end (AC-3)', async () => {
        const { started, task, mods } = await runBatch({ count: 3, real: [2] });

        expect(started.progress.items?.map(i => [i.workshopId, i.stage])).toEqual([
          ['100', 'queued'],
          ['200', 'queued'],
          ['300', 'queued'],
        ]);
        const stageStartedAt = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
        expect(task?.progress.items).toEqual([
          {
            modId: mods[0].id,
            workshopId: '100',
            name: 'Mod 1',
            stage: 'done',
            outcome: 'done',
            stageStartedAt,
          },
          {
            modId: mods[1].id,
            workshopId: '200',
            name: 'Mod 2',
            stage: 'failed',
            outcome: 'failed',
            failedAtStage: 'linking',
            reasonCode: 'REAL_FOLDER_EXISTS',
            reason: REASON_TEXT.REAL_FOLDER_EXISTS,
            stageStartedAt,
          },
          {
            modId: mods[2].id,
            workshopId: '300',
            name: 'Mod 3',
            stage: 'done',
            outcome: 'done',
            stageStartedAt,
          },
        ]);
      });

      it('publishes the linking and keys stages in the task items while a mod is finalized (AC-3)', async () => {
        const seen: (string | undefined)[] = [];
        const original = ModSyncService.prototype.finalizeMod;
        try {
          await runBatch({
            count: 1,
            onHarness: h => {
              vi.spyOn(h.service, 'finalizeMod').mockImplementation(
                (server, mod, roots, onStage) => {
                  original.call(h.service, server, mod, roots, stage => {
                    onStage?.(stage);
                    seen.push(h.taskRegistry.list()[0]?.progress.items?.[0]?.stage);
                  });
                },
              );
            },
          });
        } finally {
          vi.restoreAllMocks();
        }

        expect(seen).toEqual(['linking', 'keys']);
      });

      it('records a SteamCMD error line as a failed item at the downloading stage', async () => {
        const { task } = await runBatch({
          count: 2,
          lines: [okLine(1), 'ERROR! Download item 200 failed (Timeout).'],
        });

        expect(task?.progress.items?.[1]).toMatchObject({
          outcome: 'failed',
          failedAtStage: 'downloading',
          reasonCode: 'STEAMCMD_ITEM_ERROR',
          reason: 'Timeout',
        });
      });

      describe('progress and stages (AC-19..AC-26)', () => {
        type Snap = {
          line: string;
          message: string | null | undefined;
          progress: NonNullable<ReturnType<BackgroundTaskRegistry['get']>>['progress'];
        };

        /** Feeds `lines` one by one and records the task state after each. */
        async function runLines(opts: {
          count: number;
          lines: string[];
          action?: 'download' | 'verify';
          sizes?: (n: number) => number | null;
        }) {
          const h = harness();
          const snaps: Snap[] = [];
          try {
            const mods: ServerMod[] = [];
            for (let n = 1; n <= opts.count; n++) {
              mods.push(h.addMod(n, { sizeBytes: opts.sizes ? opts.sizes(n) : null }));
              fs.mkdirSync(contentOf(n), { recursive: true });
            }
            vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
              for (const line of opts.lines) {
                onLine?.(line);
                const task = h.taskRegistry.list()[0];
                snaps.push({ line, message: task?.message, progress: task?.progress });
              }
              return { code: 0, output: '', cancelled: false, stalled: false };
            });
            const started =
              opts.action === 'verify'
                ? await h.service.verifyMods(h.server, {})
                : await h.service.downloadBatch(h.server, {
                    scope: 'selected',
                    modIds: mods.map(m => m.id),
                  });
            await vi.waitFor(
              () => expect(h.taskRegistry.get(started.id)?.state).not.toBe('running'),
              TASK_WAIT,
            );
            return { snaps, task: h.taskRegistry.get(started.id), mods };
          } finally {
            h.dbInst.close();
          }
        }

        it('shows "Downloading N of X mods: <name>" with the 1-based position (AC-19)', async () => {
          const { snaps } = await runLines({
            count: 2,
            lines: ['Downloading item 100 ...', okLine(1), 'Downloading item 200 ...'],
          });

          expect(snaps[0].message).toBe('Downloading 1 of 2 mods: Mod 1');
          expect(snaps[0].progress).toMatchObject({
            currentIndex: 1,
            currentItem: 'Mod 1',
            totalItems: 2,
            phase: 'downloading',
          });
          expect(snaps[1].message).toBe('Completed 1/2: Mod 1');
          expect(snaps[2].message).toBe('Downloading 2 of 2 mods: Mod 2');
          expect(snaps[2].progress.currentIndex).toBe(2);
        });

        it('shows "Verifying N of X mods: <name>" for a verify run with the same stages (AC-26)', async () => {
          const { snaps, task } = await runLines({
            count: 2,
            action: 'verify',
            lines: ['Downloading item 100 ...', okLine(1)],
          });

          expect(snaps[0].message).toBe('Verifying 1 of 2 mods: Mod 1');
          expect(snaps[0].progress.phase).toBe('verifying');
          expect(snaps[0].progress.items?.[0].stage).toBe('downloading');
          expect(snaps[0].progress.items?.[0].stageStartedAt).toEqual(expect.any(String));
          expect(snaps[1].progress.percent).toBe(50);
          expect(task?.state).toBe('succeeded');
        });

        it('publishes the failed stage of a mod SteamCMD never reported on in the final items', async () => {
          const { task } = await runLines({ count: 2, lines: [okLine(1)] });
          expect(task?.progress.items?.map(i => i.stage)).toEqual(['done', 'failed']);
          expect(task?.progress.items?.[1]).toMatchObject({ reasonCode: 'NO_RESULT' });
        });

        it('publishes every unreported mod as failed in the final items when the whole batch fails', async () => {
          const { task } = await runLines({ count: 2, lines: [] });

          expect(task?.state).toBe('failed');
          expect(task?.progress.items?.map(i => i.stage)).toEqual(['failed', 'failed']);
          expect(task?.progress.items?.map(i => i.reasonCode)).toEqual(['NO_RESULT', 'NO_RESULT']);
        });

        it('keeps the current mod and index from the batch when a Success line has no Downloading line first', async () => {
          const { snaps } = await runLines({ count: 2, lines: [okLine(1)] });
          expect(snaps[0].progress.currentItem).toBeFalsy();
          expect(snaps[0].progress.currentIndex).toBeFalsy();
        });

        it('does not move the current mod to the one that just succeeded', async () => {
          const { snaps } = await runLines({
            count: 2,
            lines: ['Downloading item 200 ...', okLine(1)],
          });
          expect(snaps[1].progress).toMatchObject({ currentItem: 'Mod 2', currentIndex: 2 });
        });

        it('stamps stageStartedAt on the current mod and leaves queued mods without it (AC-20)', async () => {
          const { snaps } = await runLines({ count: 2, lines: ['Downloading item 100 ...'] });

          const [current, queued] = snaps[0].progress.items ?? [];
          expect(current).toMatchObject({ stage: 'downloading' });
          expect(Date.parse(current.stageStartedAt ?? '')).not.toBeNaN();
          expect(queued).toMatchObject({ stage: 'queued' });
          expect(queued).not.toHaveProperty('stageStartedAt');
        });

        it('weights the percent by the stored sizes (AC-23)', async () => {
          const { snaps } = await runLines({
            count: 2,
            sizes: n => (n === 1 ? 300 : 100),
            lines: [okLine(1)],
          });
          expect(snaps[0].progress).toMatchObject({ percent: 75, completedItems: 1 });
        });

        it('lets the Success-line bytes replace the stored size (AC-21)', async () => {
          const { snaps } = await runLines({
            count: 2,
            sizes: () => 100,
            lines: ['Success. Downloaded item 100 to "x" (300 bytes)'],
          });
          expect(snaps[0].progress.percent).toBe(75);
        });

        it('keeps the stored size when the Success line has no bytes (AC-21)', async () => {
          const { snaps } = await runLines({
            count: 2,
            sizes: () => 100,
            lines: ['Success. Downloaded item 100 to "x"'],
          });
          expect(snaps[0].progress.percent).toBe(50);
        });

        it('counts a failed mod as settled in the percent (AC-25)', async () => {
          const { snaps } = await runLines({
            count: 2,
            sizes: () => 100,
            lines: ['ERROR! Download item 100 failed (Timeout).'],
          });
          expect(snaps[0].progress).toMatchObject({ percent: 50, completedItems: 1 });
        });

        it('falls back to the settled count when no size is known (AC-24)', async () => {
          const { snaps } = await runLines({ count: 4, lines: [okLine(1)] });
          expect(snaps[0].progress.percent).toBe(25);
        });

        it('pushes the full progress patch on every finalize stage change (AC-20, AC-26)', async () => {
          const stages: {
            stage: string | undefined;
            progress: Snap['progress'] | undefined;
          }[] = [];
          const original = ModSyncService.prototype.finalizeMod;
          const h = harness();
          try {
            h.addMod(1);
            h.addMod(2);
            fs.mkdirSync(contentOf(1), { recursive: true });
            fs.mkdirSync(contentOf(2), { recursive: true });
            vi.spyOn(h.service, 'finalizeMod').mockImplementation((server, mod, roots, onStage) => {
              original.call(h.service, server, mod, roots, stage => {
                onStage?.(stage);
                const task = h.taskRegistry.list()[0];
                stages.push({
                  stage: task?.progress.items?.find(i => i.workshopId === '100')?.stage,
                  progress: task?.progress,
                });
              });
            });
            vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
              onLine?.('Downloading item 100 ...');
              onLine?.(okLine(1));
              return { code: 0, output: '', cancelled: false, stalled: false };
            });
            const started = await h.service.downloadBatch(h.server, {
              scope: 'selected',
              modIds: [modId(1), modId(2)],
            });
            await vi.waitFor(
              () => expect(h.taskRegistry.get(started.id)?.state).not.toBe('running'),
              TASK_WAIT,
            );
          } finally {
            vi.restoreAllMocks();
            h.dbInst.close();
          }

          expect(stages.map(s => s.stage)).toEqual(['linking', 'keys']);
          for (const { progress } of stages) {
            expect(progress).toMatchObject({
              currentIndex: 1,
              currentItem: 'Mod 1',
              totalItems: 2,
              completedItems: 0,
              percent: 0,
            });
            expect(progress?.items).toHaveLength(2);
          }
        });
      });

      describe('SteamCMD error reason text', () => {
        /** Runs one mod whose SteamCMD error line carries `reason`; records the task message after each line. */
        async function runErrorLine(reason: string) {
          const messages: (string | null | undefined)[] = [];
          const { task } = await runBatch({
            count: 1,
            onHarness: h => {
              vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
                onLine?.(`ERROR! Download item 100 failed (${reason}).`);
                messages.push(h.taskRegistry.list()[0]?.message);
                return { code: 0, output: '', cancelled: false, stalled: false };
              });
            },
          });
          return { task, progressMessage: messages[0], reason: task?.progress.items?.[0]?.reason };
        }

        it('shows a reason with control characters on one line in the item and the progress message', async () => {
          const { progressMessage, reason } = await runErrorLine('a\nb\rc\td\u0000e\u001bf');

          expect(reason).toBe('a b c d e f');
          expect(progressMessage).toBe('Failed Mod 1: a b c d e f');
          expect(progressMessage).not.toMatch(/\p{Cc}/u);
        });

        it('caps a long reason at 300 characters in both the item and the progress message', async () => {
          const { progressMessage, reason } = await runErrorLine('y\n'.repeat(400));

          expect(reason).toHaveLength(300);
          expect(reason).not.toMatch(/\p{Cc}/u);
          expect(progressMessage).toBe(`Failed Mod 1: ${reason}`);
        });
      });

      describe('two server mods sharing one workshop id', () => {
        /** Both mods target Workshop item 100; only that one item is downloaded. */
        async function runShared(action: 'download' | 'verify') {
          const h = harness();
          try {
            // The unique index already blocks duplicates in the database; drop it to test the defensive path.
            h.dbInst.sqlite.exec('DROP INDEX uq_server_mods_server_workshop');
            h.addMod(1);
            h.addMod(2, { workshopId: '100' });
            fs.mkdirSync(contentOf(1), { recursive: true });
            const totals: (number | undefined)[] = [];
            vi.mocked(h.runner.runSession).mockImplementationOnce(async ({ onLine }) => {
              totals.push(h.taskRegistry.list()[0]?.progress.totalItems);
              onLine?.('Downloading item 100 ...');
              totals.push(h.taskRegistry.list()[0]?.progress.totalItems);
              onLine?.(okLine(1));
              totals.push(h.taskRegistry.list()[0]?.progress.totalItems);
              return { code: 0, output: '', cancelled: false, stalled: false };
            });
            const started =
              action === 'verify'
                ? await h.service.verifyMods(h.server, {})
                : await h.service.downloadBatch(h.server, {
                    scope: 'selected',
                    modIds: [modId(1), modId(2)],
                  });
            await vi.waitFor(
              () => expect(h.taskRegistry.get(started.id)?.state).not.toBe('running'),
              TASK_WAIT,
            );
            return { started, task: h.taskRegistry.get(started.id), totals };
          } finally {
            h.dbInst.close();
          }
        }

        it.each(['download', 'verify'] as const)(
          'counts the unique workshop id once from the start and never shrinks the total (%s)',
          async action => {
            const { started, task, totals } = await runShared(action);

            expect(started.progress.totalItems).toBe(1);
            expect(totals).toEqual([1, 1, 1]);
            expect(task?.progress).toMatchObject({
              totalItems: 1,
              completedItems: 1,
              percent: 100,
            });
          },
        );
      });

      it('keeps absolute paths and secrets out of the item reasons and the message (AC-4, AC-6)', async () => {
        const { task } = await runBatch({ count: 2, real: [1, 2] });

        const visible = JSON.stringify([task?.message, task?.progress.items]);
        expect(visible).not.toContain(tmpDir);
        expect(visible).not.toContain(path.basename(tmpDir));
      });

      describe('server log (AC-4)', () => {
        it('warns once per failed mod and logs one info summary', async () => {
          const logger = makeLogger();
          const { server, mods } = await runBatch({ count: 3, real: [2, 3], logger });

          expect(logger.warn).toHaveBeenCalledTimes(2);
          const [fields, msg] = logger.warn.mock.calls[0];
          expect(msg).toEqual(expect.any(String));
          expect(fields).toMatchObject({
            serverId: server.id,
            modId: mods[1].id,
            workshopId: '200',
            modName: 'Mod 2',
            stage: 'linking',
            reasonCode: 'REAL_FOLDER_EXISTS',
            reason: REASON_TEXT.REAL_FOLDER_EXISTS,
            code: 0,
            cancelled: false,
            stalled: false,
          });
          expect(fields.taskId).toEqual(expect.any(String));
          expect(logger.info).toHaveBeenCalledTimes(1);
          expect(logger.info.mock.calls[0][0]).toMatchObject({
            serverId: server.id,
            kind: 'mod_batch_download',
            done: 1,
            failed: 2,
            code: 0,
            cancelled: false,
            stalled: false,
          });
        });

        it('puts the absolute path only in the detail field', async () => {
          const logger = makeLogger();
          await runBatch({ count: 1, real: [1], logger });

          const [fields] = logger.warn.mock.calls[0];
          expect(fields.detail).toContain(installPath);
          expect(fields.reason).not.toContain(installPath);
        });

        it('logs the SteamCMD exit state for a mod without a result', async () => {
          const logger = makeLogger();
          await runBatch({ count: 1, lines: [], result: { code: 8 }, logger });

          expect(logger.warn.mock.calls[0][0]).toMatchObject({
            reasonCode: 'STEAMCMD_EXIT',
            stage: 'queued',
            code: 8,
          });
        });

        it('logs no secret, settings or command line', async () => {
          const logger = makeLogger();
          await runBatch({ count: 2, real: [1], logger, steamUsername: 'secret-account' });

          const logged = JSON.stringify([...logger.warn.mock.calls, ...logger.info.mock.calls]);
          expect(logged).not.toContain('secret-account');
          expect(logged).not.toContain('steamPassword');
          expect(logged).not.toContain('+workshop_download_item');
          expect(logged).not.toContain('+force_install_dir');
        });

        it('logs only the summary when nothing failed', async () => {
          const logger = makeLogger();
          await runBatch({ count: 1, logger });

          expect(logger.warn).not.toHaveBeenCalled();
          expect(logger.info).toHaveBeenCalledTimes(1);
        });

        it('logs nothing when the run was cancelled', async () => {
          const logger = makeLogger();
          await runBatch({ count: 1, lines: [], result: { cancelled: true, code: 1 }, logger });

          expect(logger.warn).not.toHaveBeenCalled();
          expect(logger.info).not.toHaveBeenCalled();
        });

        it('logs nothing when the sign-in failed', async () => {
          const logger = makeLogger();
          await runBatch({
            count: 1,
            lines: [],
            result: { loginFailure: 'STEAM_LOGIN_FAILED', code: 5 },
            logger,
          });

          expect(logger.warn).not.toHaveBeenCalled();
          expect(logger.info).not.toHaveBeenCalled();
        });

        it('logs only the summary when SteamCMD stalled before any mod failed', async () => {
          const logger = makeLogger();
          await runBatch({ count: 1, lines: [], result: { stalled: true, code: 1 }, logger });

          expect(logger.warn).not.toHaveBeenCalled();
          expect(logger.info).toHaveBeenCalledTimes(1);
          expect(logger.info.mock.calls[0][0]).toMatchObject({ stalled: true, done: 0, failed: 0 });
        });

        it('logs the mods that failed before a stall, then the summary, without blaming the unreported mod', async () => {
          const logger = makeLogger();
          const { mods } = await runBatch({
            count: 2,
            lines: ['ERROR! Download item 100 failed (Timeout).'],
            result: { stalled: true, code: 1 },
            logger,
          });

          expect(logger.warn).toHaveBeenCalledTimes(1);
          expect(logger.warn.mock.calls[0][0]).toMatchObject({
            modId: mods[0].id,
            workshopId: '100',
            reasonCode: 'STEAMCMD_ITEM_ERROR',
            reason: 'Timeout',
            stalled: true,
          });
          expect(logger.info).toHaveBeenCalledTimes(1);
          expect(logger.info.mock.calls[0][0]).toMatchObject({ stalled: true, done: 0, failed: 1 });
        });

        it('works without a logger', async () => {
          const { task } = await runBatch({ count: 1, real: [1] });
          expect(task?.state).toBe('failed');
        });
      });

      describe('finalizeMod', () => {
        const roots = () => ({ workshopRoot: workshopPath, workshopAppId: 221100 });

        it('reports linking then keys for an enabled mod and links it', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const mod = addMod(1);
            fs.mkdirSync(path.join(contentOf(1), 'keys'), { recursive: true });
            fs.writeFileSync(path.join(contentOf(1), 'keys', 'a.bikey'), 'K');
            const stages: string[] = [];

            service.finalizeMod(server, mod, roots(), stage => stages.push(stage));

            expect(stages).toEqual(['linking', 'keys']);
            expect(fs.lstatSync(path.join(installPath, '@Mod1')).isSymbolicLink()).toBe(true);
          } finally {
            dbInst.close();
          }
        });

        it('skips the keys stage for a disabled mod', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const mod = addMod(1, { enabled: false });
            fs.mkdirSync(contentOf(1), { recursive: true });
            const stages: string[] = [];

            service.finalizeMod(server, mod, roots(), stage => stages.push(stage));

            expect(stages).toEqual(['linking']);
          } finally {
            dbInst.close();
          }
        });

        it('runs without a stage callback', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const mod = addMod(1);
            fs.mkdirSync(contentOf(1), { recursive: true });
            expect(() => service.finalizeMod(server, mod, roots())).not.toThrow();
          } finally {
            dbInst.close();
          }
        });

        it('throws a step error REAL_FOLDER_EXISTS at the linking stage and keeps the real folder', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const mod = addMod(1);
            fs.mkdirSync(contentOf(1), { recursive: true });
            mount('@Mod1');

            expect(() => service.finalizeMod(server, mod, roots())).toThrow(
              expect.objectContaining({
                name: 'ModStepError',
                stage: 'linking',
                reasonCode: 'REAL_FOLDER_EXISTS',
                reason: REASON_TEXT.REAL_FOLDER_EXISTS,
              }),
            );
            expect(fs.lstatSync(path.join(installPath, '@Mod1')).isSymbolicLink()).toBe(false);
          } finally {
            dbInst.close();
          }
        });

        it('throws CONTENT_MISSING when the downloaded content is absent', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const mod = addMod(1);

            expect(() => service.finalizeMod(server, mod, roots())).toThrow(
              expect.objectContaining({ stage: 'linking', reasonCode: 'CONTENT_MISSING' }),
            );
          } finally {
            dbInst.close();
          }
        });

        it('throws KEYS_FAILED at the keys stage when the keys cannot be copied', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const mod = addMod(1);
            fs.mkdirSync(path.join(contentOf(1), 'keys'), { recursive: true });
            fs.writeFileSync(path.join(contentOf(1), 'keys', 'a.bikey'), 'K');
            // A file where the server keys directory should be makes the key copy fail.
            fs.writeFileSync(path.join(installPath, 'keys'), 'not a directory');

            expect(() => service.finalizeMod(server, mod, roots())).toThrow(
              expect.objectContaining({ stage: 'keys', reasonCode: 'KEYS_FAILED' }),
            );
          } finally {
            dbInst.close();
          }
        });

        it('throws MOD_REMOVED when the mod row is gone', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const mod = addMod(1);
            dbInst.db.delete(serverMods).where(eq(serverMods.id, mod.id)).run();

            expect(() => service.finalizeMod(server, mod, roots())).toThrow(
              expect.objectContaining({ reasonCode: 'MOD_REMOVED' }),
            );
          } finally {
            dbInst.close();
          }
        });

        it('does nothing for a row without a Workshop id', () => {
          const { dbInst, server, addMod, service } = harness();
          try {
            const local = addMod(1, { sourceType: 'local', workshopId: null });
            const stages: string[] = [];

            service.finalizeMod(server, local, roots(), stage => stages.push(stage));

            expect(stages).toEqual([]);
            expect(fs.existsSync(path.join(installPath, '@Mod1'))).toBe(false);
          } finally {
            dbInst.close();
          }
        });
      });
    });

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
            errorCode: 'SERVER_SHARED_MODS_LOCKED',
            params: { name: 'Sibling' },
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
          await vi.waitFor(
            () => expect(taskRegistry.get(task.id)?.state).not.toBe('running'),
            TASK_WAIT,
          );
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
        expect(t?.message).toBe(
          'Failed to download mod(s):\n1 mod: the mod was removed or disabled during the run — Mod 1',
        );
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
        expect(t?.message).toBe(
          'Failed to download mod(s):\n1 mod: the mod was removed or disabled during the run — Mod 1',
        );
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
