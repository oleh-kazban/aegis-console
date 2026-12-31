import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  configureVaultKeyDir,
  type DsmDatabase,
  encryptVaultSecret,
  initDatabase,
  resolveVaultKey,
  type Server,
  servers,
  steamSettings,
} from '@aegis/database';

import { ServiceError } from '../service-error';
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
        isBusy: () => false,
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
        backupRootDir: path.join(tmpDir, 'backups'),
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
        backupRootDir: path.join(tmpDir, 'backups'),
      });

      await expect(service.startUpdate(server, 'verify')).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
      });
    } finally {
      dbInst.close();
    }
  });

  describe('serverDZ.cfg protection during update', () => {
    const ORIGINAL = 'hostname = "Original";\n';
    const NOTE = 'serverDZ.cfg was changed by the update and has been restored.';
    type SessionResult = Record<string, unknown>;
    type RunnerCall = {
      commands: string[];
      preLoginArgs?: string[];
      secrets?: string[];
      onLine?: (line: string) => void;
      onStatusChange?: (status: string) => void;
    };

    let backupRoot: string;
    let cfgPath: string;

    beforeEach(() => {
      configureVaultKeyDir(tmpDir);
      backupRoot = path.join(tmpDir, 'backups');
      cfgPath = path.join(installPath, 'serverDZ.cfg');
    });

    async function runTask(
      mode: 'update' | 'verify',
      session: (calls: RunnerCall[], db: DsmDatabase) => Promise<SessionResult>,
      opts: { backupRootDir?: string; branch?: string; branchPassword?: string } = {},
    ) {
      const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
      try {
        const now = new Date();
        dbInst.db
          .update(steamSettings)
          .set({
            steamCmdPath: steamCmdBin,
            ...(opts.branch ? { branch: opts.branch } : {}),
            ...(opts.branchPassword
              ? {
                  branchPasswordEncrypted: encryptVaultSecret(
                    opts.branchPassword,
                    resolveVaultKey(),
                  ),
                }
              : {}),
            updatedAt: now,
          })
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
        const calls: RunnerCall[] = [];
        const runSession = vi.fn(async (args: RunnerCall) => {
          calls.push(args);
          return await session(calls, dbInst.db);
        });
        const broadcast = vi.fn();
        const taskRegistry = new BackgroundTaskRegistry({ broadcast });
        const service = new ServerUpdateService({
          db: dbInst.db,
          steamHealth: new SteamHealthService(dbInst.db, 'win32'),
          taskRegistry,
          backupRootDir: opts.backupRootDir ?? backupRoot,
          runner: { runSession, isBusy: () => false } as unknown as SteamRunnerService,
        });
        const started = await service.startUpdate(server, mode);
        for (let i = 0; i < 200 && taskRegistry.get(started.id)?.state === 'running'; i++) {
          await new Promise(resolve => setTimeout(resolve, 5));
        }
        const task = taskRegistry.get(started.id);
        if (!task) throw new Error('task missing');
        return { task, calls, runSession, broadcast };
      } finally {
        dbInst.close();
      }
    }

    const ok: SessionResult = { code: 0, output: '', cancelled: false, stalled: false };
    const outcomes: [string, SessionResult, string][] = [
      ['succeeded', ok, 'succeeded'],
      ['failed non-zero exit', { ...ok, code: 7 }, 'failed'],
      ['cancelled', { ...ok, cancelled: true }, 'succeeded'],
      ['stalled', { ...ok, stalled: true }, 'failed'],
      [
        'login failure',
        { ...ok, loginFailure: 'STEAM_LOGIN_FAILED', loginFailureReason: 'bad login' },
        'failed',
      ],
    ];

    it.each(outcomes)(
      'restores a serverDZ.cfg changed by a %s session and notes it',
      async (_name, result) => {
        fs.writeFileSync(cfgPath, ORIGINAL);
        const { task } = await runTask('update', async () => {
          fs.writeFileSync(cfgPath, 'hostname = "Overwritten";\n');
          return result;
        });

        expect(fs.readFileSync(cfgPath, 'utf8')).toBe(ORIGINAL);
        expect(task.message?.endsWith(NOTE)).toBe(true);
      },
    );

    it('restores a serverDZ.cfg changed before the runner throws', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      const { task } = await runTask('update', async () => {
        fs.writeFileSync(cfgPath, 'garbage');
        throw new Error('spawn failed');
      });

      expect(task.state).toBe('failed');
      expect(fs.readFileSync(cfgPath, 'utf8')).toBe(ORIGINAL);
    });

    const startFailure = () =>
      new ServiceError(409, 'STEAMCMD_START_FAILED', 'SteamCMD could not be started.');

    it('says the config was restored when the runner throws after changing it, keeping the code', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      const { task } = await runTask('update', async () => {
        fs.writeFileSync(cfgPath, 'garbage');
        throw startFailure();
      });

      expect(task.errorCode).toBe('STEAMCMD_START_FAILED');
      expect(task.message).toBe(`SteamCMD could not be started. ${NOTE}`);
    });

    it('adds no note when the runner throws and serverDZ.cfg is unchanged', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      const { task } = await runTask('update', async () => {
        throw startFailure();
      });

      expect(task.errorCode).toBe('STEAMCMD_START_FAILED');
      expect(task.message).toBe('SteamCMD could not be started.');
    });

    it('still restores the config when the runner throws something that is not an Error', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      const { task } = await runTask('update', async () => {
        fs.writeFileSync(cfgPath, 'garbage');
        throw 'boom';
      });

      expect(task.state).toBe('failed');
      expect(fs.readFileSync(cfgPath, 'utf8')).toBe(ORIGINAL);
    });

    it('restores a serverDZ.cfg deleted by the update', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      const { task } = await runTask('update', async () => {
        fs.rmSync(cfgPath);
        return ok;
      });

      expect(fs.readFileSync(cfgPath, 'utf8')).toBe(ORIGINAL);
      expect(task.message?.endsWith(NOTE)).toBe(true);
    });

    it('backs up serverDZ.cfg under the backup root before SteamCMD starts', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      let backupsAtStart: string[] = [];
      await runTask('update', async () => {
        const dir = path.join(backupRoot, '00000000-0000-4000-8000-000000000001');
        try {
          backupsAtStart = fs.readdirSync(dir);
        } catch {
          backupsAtStart = [];
        }
        return ok;
      });

      expect(backupsAtStart).toHaveLength(1);
      expect(backupsAtStart[0]).toMatch(/^serverDZ\.cfg\.bak_/);
    });

    it('writes nothing and adds no note when serverDZ.cfg is unchanged', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      // Pin the mtime in the past: any rewrite would move it to now.
      const pinned = new Date('2020-01-01T00:00:00Z');
      fs.utimesSync(cfgPath, pinned, pinned);
      const { task } = await runTask('update', async () => ok);

      expect(task.state).toBe('succeeded');
      expect(task.message).not.toContain('restored');
      const fd = fs.openSync(cfgPath, 'r');
      try {
        expect(fs.fstatSync(fd).mtimeMs).toBe(pinned.getTime());
        expect(fs.readFileSync(fd, 'utf8')).toBe(ORIGINAL);
      } finally {
        fs.closeSync(fd);
      }
    });

    it('leaves a serverDZ.cfg created by the update when none existed before', async () => {
      const { task } = await runTask('update', async () => {
        fs.writeFileSync(cfgPath, 'created by update');
        return ok;
      });

      expect(fs.readFileSync(cfgPath, 'utf8')).toBe('created by update');
      expect(task.message).not.toContain('restored');
    });

    it('does not start SteamCMD and fails when the backup cannot be made', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      const blocker = path.join(tmpDir, 'not-a-dir');
      fs.writeFileSync(blocker, 'file');
      const { task, runSession } = await runTask('update', async () => ok, {
        backupRootDir: blocker,
      });

      expect(runSession).not.toHaveBeenCalled();
      expect(task.state).toBe('failed');
      expect(task.message).toMatch(/^Cannot back up serverDZ\.cfg before the update/);
    });

    it('fails and names the backup path when the restore fails', async () => {
      fs.writeFileSync(cfgPath, ORIGINAL);
      const { task } = await runTask('update', async () => {
        fs.rmSync(cfgPath);
        fs.mkdirSync(cfgPath);
        return ok;
      });

      expect(task.state).toBe('failed');
      expect(task.message).toContain('The original is saved at ');
      expect(task.message).toContain(path.join(backupRoot, '00000000-0000-4000-8000-000000000001'));
    });

    it.each(['update', 'verify'] as const)(
      'never references profiles/ in the %s SteamCMD command line',
      async mode => {
        const { calls } = await runTask(mode, async () => ok);

        expect(calls).toHaveLength(1);
        const all = [...(calls[0]?.preLoginArgs ?? []), ...(calls[0]?.commands ?? [])];
        expect(all.some(arg => /profiles/i.test(arg))).toBe(false);
        expect(all.includes('validate')).toBe(mode === 'verify');
      },
    );

    describe('SteamCMD output and result', () => {
      const progressLine = 'Update state (0x61) downloading, progress: 42.71 (4271000 / 10000000)';

      it('publishes parsed app progress lines as task progress', async () => {
        const { broadcast } = await runTask('update', async calls => {
          calls[0]?.onLine?.(progressLine);
          return ok;
        });

        const messages = broadcast.mock.calls.map(
          ([, data]) => (data as { task: { message: string | null } }).task.message,
        );
        expect(messages).toContain('downloading (43%)');
      });

      it('ignores output lines that are not progress or errors', async () => {
        const { task, broadcast } = await runTask('update', async calls => {
          calls[0]?.onLine?.('Loading Steam API...OK');
          return ok;
        });

        expect(task.state).toBe('succeeded');
        const messages = broadcast.mock.calls.map(
          ([, data]) => (data as { task: { message: string | null } }).task.message,
        );
        expect(messages.some(m => m?.includes('%'))).toBe(false);
      });

      it('stores the session status SteamCMD reports', async () => {
        let stored: string | undefined;
        await runTask('update', async (calls, db) => {
          calls[0]?.onStatusChange?.('AUTHENTICATED');
          stored = db
            .select()
            .from(steamSettings)
            .where(eq(steamSettings.id, 'default'))
            .get()?.sessionStatus;
          return ok;
        });

        expect(stored).toBe('AUTHENTICATED');
      });

      it('fails with the SteamCMD error reason when an app install error line was printed', async () => {
        const { task } = await runTask('update', async calls => {
          calls[0]?.onLine?.("ERROR! Failed to install app '223350' (Disk write failure)");
          return ok;
        });

        expect(task.state).toBe('failed');
        expect(task.errorCode).toBe('INTERNAL_SERVER_ERROR');
        expect(task.message).toBe('SteamCMD error: Disk write failure');
      });

      it.each([
        ['update', 'Updated'],
        ['verify', 'Verified'],
      ] as const)('reports the installed build after a %s', async (mode, verb) => {
        const { task } = await runTask(mode, async () => {
          fs.writeFileSync(
            path.join(installPath, 'steamapps', 'appmanifest_223350.acf'),
            '"AppState" { "buildid" "1234" }',
          );
          return ok;
        });

        expect(task.message).toBe(`${verb} DayZ Server (build 1234).`);
      });

      it('reports a plain completion when no appmanifest exists afterwards', async () => {
        const { task } = await runTask('update', async () => ok);

        expect(task.message).toBe('Updated DayZ Server files.');
      });
    });

    describe('branch argument safety (SR-2, SR-3)', () => {
      const ok = { code: 0, output: '', cancelled: false, stalled: false };

      it.each(['-evil', '+quit', 'two words', 'tab\tbranch'])(
        'fails the update with 400 VALIDATION_FAILED for the stored branch %j without starting SteamCMD',
        async branch => {
          const { task, runSession } = await runTask('update', async () => ok, { branch });

          expect(runSession).not.toHaveBeenCalled();
          expect(task.state).toBe('failed');
          expect(task.errorCode).toBe('VALIDATION_FAILED');
        },
      );

      it.each(['-evil', '+quit', 'two words', 'tab\tpw'])(
        'fails the update with 400 VALIDATION_FAILED for the stored branch password %j without starting SteamCMD',
        async branchPassword => {
          const { task, runSession } = await runTask('update', async () => ok, {
            branch: 'experimental',
            branchPassword,
          });

          expect(runSession).not.toHaveBeenCalled();
          expect(task.state).toBe('failed');
          expect(task.errorCode).toBe('VALIDATION_FAILED');
        },
      );

      it('passes a safe branch password to the runner as -betapassword and as a redaction secret', async () => {
        const { task, calls } = await runTask('update', async () => ok, {
          branch: 'experimental',
          branchPassword: 'beta-password-99',
        });

        expect(task.state).toBe('succeeded');
        expect(calls[0]?.commands).toEqual(
          expect.arrayContaining(['-beta', 'experimental', '-betapassword', 'beta-password-99']),
        );
        expect(calls[0]?.secrets).toEqual(['beta-password-99']);
      });

      it('passes no secrets on the public branch', async () => {
        const { calls } = await runTask('update', async () => ok);

        expect(calls[0]?.secrets).toEqual([]);
      });
    });
  });

  describe('update status refresh throttle (CR-9, SR-1)', () => {
    const OUT = (id: string) =>
      `"223350"\n{\n  "depots"\n  {\n    "branches"\n    {\n      "public"\n      {\n        "buildid" "${id}"\n      }\n    }\n  }\n}`;

    function setup(flags: { runnerBusy?: boolean; taskBusy?: boolean } = {}) {
      const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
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
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      const state = { runnerBusy: flags.runnerBusy ?? false, taskBusy: flags.taskBusy ?? false };
      let build = 1005;
      const runSession = vi.fn(async () => ({
        code: 0,
        output: OUT(String(build++)),
        cancelled: false,
        stalled: false,
      }));
      const taskRegistry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      vi.spyOn(taskRegistry, 'isSteamCmdBusy').mockImplementation(() => state.taskBusy);
      const steamHealth = new SteamHealthService(dbInst.db, 'win32');
      const service = new ServerUpdateService({
        db: dbInst.db,
        steamHealth,
        taskRegistry,
        backupRootDir: path.join(tmpDir, 'backups'),
        runner: { runSession, isBusy: () => state.runnerBusy } as unknown as SteamRunnerService,
      });
      return { dbInst, server, service, runSession, state, steamHealth };
    }

    /** Makes the runner or the task registry busy while getHealth() is awaited. */
    function flipBusyDuringHealth(
      steamHealth: SteamHealthService,
      state: { runnerBusy: boolean; taskBusy: boolean },
      flags: Partial<typeof state>,
    ): void {
      const realGetHealth = steamHealth.getHealth.bind(steamHealth);
      vi.spyOn(steamHealth, 'getHealth').mockImplementation(async () => {
        const health = await realGetHealth();
        Object.assign(state, flags);
        return health;
      });
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('returns the cached build without calling SteamCMD for a refresh within 30 s', async () => {
      const { dbInst, server, service, runSession } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: true });
        vi.advanceTimersByTime(29_999);
        const status = await service.getUpdateStatus(server, { refresh: true });

        expect(runSession).toHaveBeenCalledTimes(1);
        expect(status.latestBuildId).toBe('1005');
      } finally {
        dbInst.close();
      }
    });

    it('fetches again for a refresh after 30 s when idle', async () => {
      const { dbInst, server, service, runSession } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: true });
        vi.advanceTimersByTime(30_000);
        const status = await service.getUpdateStatus(server, { refresh: true });

        expect(runSession).toHaveBeenCalledTimes(2);
        expect(status.latestBuildId).toBe('1006');
      } finally {
        dbInst.close();
      }
    });

    it.each([
      ['the runner', { runnerBusy: true }],
      ['the task registry', { taskBusy: true }],
    ])('serves the cached build while %s is busy', async (_name, flags) => {
      const { dbInst, server, service, runSession, state } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: true });
        vi.advanceTimersByTime(60_000);
        Object.assign(state, flags);
        const status = await service.getUpdateStatus(server, { refresh: true });

        expect(runSession).toHaveBeenCalledTimes(1);
        expect(status.latestBuildId).toBe('1005');
      } finally {
        dbInst.close();
      }
    });

    it.each([
      ['the runner', { runnerBusy: true }],
      ['the task registry', { taskBusy: true }],
    ])(
      'reports an unknown build with a busy reason when %s is busy and nothing is cached',
      async (_name, flags) => {
        const { dbInst, server, service, runSession } = setup(flags);
        try {
          const status = await service.getUpdateStatus(server, { refresh: true });

          expect(runSession).not.toHaveBeenCalled();
          expect(status.latestBuildId).toBeNull();
          expect(JSON.stringify(status)).toMatch(/busy/i);
        } finally {
          dbInst.close();
        }
      },
    );

    it.each([
      ['the runner', { runnerBusy: true }],
      ['the task registry', { taskBusy: true }],
    ])(
      'reports a busy unknown build without a session when %s becomes busy during getHealth',
      async (_name, flags) => {
        const { dbInst, server, service, runSession, state, steamHealth } = setup();
        flipBusyDuringHealth(steamHealth, state, flags);
        try {
          const status = await service.getUpdateStatus(server, { refresh: true });

          expect(runSession).not.toHaveBeenCalled();
          expect(status.latestBuildId).toBeNull();
          expect(JSON.stringify(status)).toMatch(/busy/i);
        } finally {
          dbInst.close();
        }
      },
    );

    it('serves the cached build without a session when the runner becomes busy during getHealth', async () => {
      const { dbInst, server, service, runSession, state, steamHealth } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: true });
        vi.advanceTimersByTime(60_000);
        flipBusyDuringHealth(steamHealth, state, { runnerBusy: true });
        const status = await service.getUpdateStatus(server, { refresh: true });

        expect(runSession).toHaveBeenCalledTimes(1);
        expect(status.latestBuildId).toBe('1005');
      } finally {
        dbInst.close();
      }
    });

    it('returns the busy result and caches nothing when the session loses the single-flight race', async () => {
      const { dbInst, server, service, runSession } = setup();
      runSession.mockRejectedValueOnce(
        new ServiceError(409, 'TASK_CONCURRENCY_CONFLICT', 'SteamCMD is busy'),
      );
      try {
        const first = await service.getUpdateStatus(server, { refresh: true });
        const second = await service.getUpdateStatus(server, { refresh: true });

        expect(first.latestBuildId).toBeNull();
        expect(JSON.stringify(first)).toMatch(/busy/i);
        expect(runSession).toHaveBeenCalledTimes(2);
        expect(second.latestBuildId).toBe('1005');
      } finally {
        dbInst.close();
      }
    });

    it('keeps the 5 min cache for a non-refresh status', async () => {
      const { dbInst, server, service, runSession } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: false });
        vi.advanceTimersByTime(5 * 60_000 - 1);
        await service.getUpdateStatus(server, { refresh: false });
        expect(runSession).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(1);
        await service.getUpdateStatus(server, { refresh: false });
        expect(runSession).toHaveBeenCalledTimes(2);
      } finally {
        dbInst.close();
      }
    });
  });

  describe('update status failure cache (SR-10)', () => {
    function setup() {
      const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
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
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      const runSession = vi.fn().mockRejectedValue(new Error('network down'));
      const service = new ServerUpdateService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry: new BackgroundTaskRegistry({ broadcast: vi.fn() }),
        backupRootDir: path.join(tmpDir, 'backups'),
        runner: { runSession, isBusy: () => false } as unknown as SteamRunnerService,
      });
      return { dbInst, server, service, runSession };
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('returns the cached failure reason for a refresh within 30 s without a second session', async () => {
      const { dbInst, server, service, runSession } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: true });
        vi.advanceTimersByTime(29_999);
        const status = await service.getUpdateStatus(server, { refresh: true });

        expect(runSession).toHaveBeenCalledTimes(1);
        expect(status.latestBuildId).toBeNull();
        expect(status.reason).toBe('network down');
      } finally {
        dbInst.close();
      }
    });

    it('uses the cached failure for a non-refresh status within 30 s', async () => {
      const { dbInst, server, service, runSession } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: true });
        vi.advanceTimersByTime(10_000);
        const status = await service.getUpdateStatus(server, { refresh: false });

        expect(runSession).toHaveBeenCalledTimes(1);
        expect(status.reason).toBe('network down');
      } finally {
        dbInst.close();
      }
    });

    it('queries again once the failure is 30 s old, also for a non-refresh status', async () => {
      const { dbInst, server, service, runSession } = setup();
      try {
        await service.getUpdateStatus(server, { refresh: true });
        vi.advanceTimersByTime(30_000);
        await service.getUpdateStatus(server, { refresh: false });

        expect(runSession).toHaveBeenCalledTimes(2);
      } finally {
        dbInst.close();
      }
    });
  });

  describe('start guard (CR-14, SR-9)', () => {
    function setup(flags: { runnerBusy?: boolean } = {}) {
      const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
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
          installPath,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      const runSession = vi.fn(async () => ({
        code: 0,
        output: '',
        cancelled: false,
        stalled: false,
      }));
      const taskRegistry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const service = new ServerUpdateService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry,
        backupRootDir: path.join(tmpDir, 'backups'),
        runner: {
          runSession,
          isBusy: () => flags.runnerBusy ?? false,
        } as unknown as SteamRunnerService,
      });
      return { dbInst, server, service, runSession, taskRegistry };
    }

    it.each(['update', 'verify'] as const)(
      'refuses %s with 409 SERVER_RUNNING_CONFIG_LOCKED when the server became active during the health check',
      async mode => {
        const { dbInst, server, service, runSession, taskRegistry } = setup();
        try {
          vi.spyOn(SteamHealthService.prototype, 'assertReady').mockImplementationOnce(async () => {
            dbInst.db
              .update(servers)
              .set({ status: 'starting' })
              .where(eq(servers.id, server.id))
              .run();
          });

          await expect(service.startUpdate(server, mode)).rejects.toMatchObject({
            statusCode: 409,
            errorCode: 'SERVER_RUNNING_CONFIG_LOCKED',
          });
          expect(runSession).not.toHaveBeenCalled();
          expect(taskRegistry.list()).toHaveLength(0);
        } finally {
          vi.restoreAllMocks();
          dbInst.close();
        }
      },
    );

    it('refuses with 409 TASK_CONCURRENCY_CONFLICT while the runner is busy', async () => {
      const { dbInst, server, service, runSession, taskRegistry } = setup({ runnerBusy: true });
      try {
        await expect(service.startUpdate(server, 'update')).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'TASK_CONCURRENCY_CONFLICT',
        });
        expect(runSession).not.toHaveBeenCalled();
        expect(taskRegistry.list()).toHaveLength(0);
      } finally {
        dbInst.close();
      }
    });
  });

  describe('update status failures', () => {
    function setup(update: Partial<typeof steamSettings.$inferInsert> | null) {
      const dbInst = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
      const now = new Date();
      if (update) {
        dbInst.db
          .update(steamSettings)
          .set({ ...update, updatedAt: now })
          .where(eq(steamSettings.id, 'default'))
          .run();
      } else {
        dbInst.db.delete(steamSettings).run();
      }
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
      const runSession = vi.fn();
      const service = new ServerUpdateService({
        db: dbInst.db,
        steamHealth: new SteamHealthService(dbInst.db, 'win32'),
        taskRegistry: new BackgroundTaskRegistry({ broadcast: vi.fn() }),
        backupRootDir: path.join(tmpDir, 'backups'),
        runner: { runSession, isBusy: () => false } as unknown as SteamRunnerService,
      });
      return { dbInst, server, service, runSession };
    }

    it('reports an unknown build with the health reason when SteamCMD is not configured', async () => {
      const { dbInst, server, service, runSession } = setup({ steamCmdPath: null });
      try {
        const status = await service.getUpdateStatus(server);

        expect(runSession).not.toHaveBeenCalled();
        expect(status.status).toBe('unknown');
        expect(status.latestBuildId).toBeNull();
        expect(status.reason).toBe('SteamCMD path is not configured.');
      } finally {
        dbInst.close();
      }
    });

    it.each([
      ['an Error', new Error('network down'), 'network down'],
      ['a non-Error value', 'boom', 'Failed to query Steam for latest build.'],
    ])('reports an unknown build when the query rejects with %s', async (_name, thrown, reason) => {
      const { dbInst, server, service, runSession } = setup({ steamCmdPath: steamCmdBin });
      runSession.mockRejectedValue(thrown);
      try {
        const status = await service.getUpdateStatus(server, { refresh: true });

        expect(status.status).toBe('unknown');
        expect(status.latestBuildId).toBeNull();
        expect(status.reason).toBe(reason);
      } finally {
        dbInst.close();
      }
    });

    it('refuses with 409 INVALID_STEAMCMD_PATH when the Steam settings row is missing', async () => {
      const { dbInst, server, service } = setup(null);
      try {
        await expect(service.getUpdateStatus(server)).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'INVALID_STEAMCMD_PATH',
        });
      } finally {
        dbInst.close();
      }
    });
  });
});
