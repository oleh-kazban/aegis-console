import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  initDatabase,
  type Server,
  serverRestartSchedules,
  servers,
} from '@aegis/database';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { FakeRconSessions } from './__fixtures__/fake-rcon-session';
import { RestartScheduleService } from './restart-schedule.service';
import { RestartSchedulerService } from './restart-scheduler.service';
import { ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOON_ID = '22222222-2222-4222-8222-222222222222';

const at = (hour: number, minute: number, second = 0): number =>
  new Date(2026, 11, 13, hour, minute, second).getTime();
const NOON = new Date(at(12, 0));

/** A scheduled countdown that ends early without a cancel gives its run back (DSM-00241). */
describe('Interrupted scheduled restart countdown', () => {
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let rcon: FakeRconSessions;
  let logger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let lifecycle: ServerLifecycleService;
  let scheduler: RestartSchedulerService;

  const row = (): Server =>
    dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get() as Server;
  const pid = () => row().processPid as number;
  const advanceTo = (time: number) => vi.advanceTimersByTimeAsync(time - Date.now());
  const shutdowns = () => rcon.commands.filter(command => command === '#shutdown').length;
  const nextRunAt = () =>
    new RestartScheduleService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      lifecycle,
    }).list(row()).nextRunAt;

  const createLifecycle = () =>
    new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: vi.fn() },
        rcon: rcon.factory,
      },
      {
        readyPollMs: 10,
        readinessProbe: async () => true,
        stopTimeoutMs: 60_000,
        pollIntervalMs: 24 * 3_600_000,
        platform: 'linux',
        logger,
      },
    );

  async function exitProcess() {
    processes.exit(pid());
    await vi.advanceTimersByTimeAsync(1_000);
  }

  async function startServer() {
    await lifecycle.start(SERVER_ID);
    await vi.advanceTimersByTimeAsync(10);
  }

  const INTERRUPTIONS: [string, () => Promise<unknown>][] = [
    ['a server crash', exitProcess],
    [
      'an operator Stop',
      async () => {
        await lifecycle.gracefulStop(SERVER_ID);
        await exitProcess();
      },
    ],
    [
      'Restart now',
      async () => {
        await lifecycle.restart(SERVER_ID);
        await exitProcess();
      },
    ],
    ['Force stop', () => lifecycle.forceStop(SERVER_ID)],
    [
      'an exit while Aegis was closed',
      async () => {
        await lifecycle.close();
        processes.alive.delete(pid());
        lifecycle = createLifecycle();
        await lifecycle.reconcile();
        scheduler.close();
        scheduler = new RestartSchedulerService({ db: dbInstance.db, lifecycle, logger });
        scheduler.start();
      },
    ],
  ];

  /** A running server whose 12:00 countdown (5 minutes) is under way at 11:56. */
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at(11, 54) - 10);
    dbInstance = initDatabase({ dbPath: ':memory:' });
    const ts = new Date(at(0, 0));
    dbInstance.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'Chernarus',
        installPath: '/opt/dayz',
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        rconIp: '127.0.0.1',
        rconPort: 2310,
        rconPassword: 'Rcon!Pass_42',
        playerWarningMinutes: [5],
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    dbInstance.db
      .insert(serverRestartSchedules)
      .values({
        id: NOON_ID,
        serverId: SERVER_ID,
        timeOfDay: '12:00',
        enabled: true,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    processes = new FakeProcessManager();
    rcon = new FakeRconSessions();
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    lifecycle = createLifecycle();
    scheduler = new RestartSchedulerService({ db: dbInstance.db, lifecycle, logger });
    await startServer();
    scheduler.start();
    await advanceTo(at(11, 56));
    expect(row().pendingStopScheduleId).toBe(NOON_ID);
  });

  afterEach(async () => {
    scheduler.close();
    await lifecycle.close();
    dbInstance.close();
    vi.useRealTimers();
  });

  it.each(INTERRUPTIONS)(
    'after %s counts down again and restarts once at the time',
    async (_label, interrupt) => {
      await interrupt();
      expect(nextRunAt()).toBe(NOON.toISOString());
      if (row().status !== 'running') await startServer();
      rcon.commands.length = 0;

      await advanceTo(at(11, 58));
      expect(row()).toMatchObject({ pendingStopAt: NOON, pendingStopScheduleId: NOON_ID });
      expect(shutdowns()).toBe(0);

      await advanceTo(at(12, 0));
      expect(shutdowns()).toBe(1);
      await exitProcess();
      await advanceTo(at(12, 5));
      expect(shutdowns()).toBe(1);
    },
  );

  it('skips and logs the run when the server is not back by the time', async () => {
    await exitProcess();

    await advanceTo(at(12, 0, 10));
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ scheduleId: NOON_ID }),
      'Scheduled restart skipped: server is not running',
    );
    await startServer();
    rcon.commands.length = 0;
    await advanceTo(at(12, 5));

    expect(rcon.commands).toEqual([]);
  });

  it('keeps a run the operator cancelled, even after a later crash', async () => {
    await lifecycle.cancelPendingStop(SERVER_ID);
    await exitProcess();
    await startServer();
    rcon.commands.length = 0;

    await advanceTo(at(12, 5));

    expect(shutdowns()).toBe(0);
    expect(row().pendingStopAt).toBeNull();
  });

  it('does not restart twice when the countdown ends early by a clock correction', async () => {
    const remaining = at(12, 0) - Date.now();
    vi.setSystemTime(Date.now() - 5_000);
    await vi.advanceTimersByTimeAsync(remaining);
    expect(Date.now()).toBeLessThan(at(12, 0));
    expect(shutdowns()).toBe(1);

    await exitProcess();
    await advanceTo(at(12, 5));

    expect(shutdowns()).toBe(1);
  });

  it('does not replay a due countdown that Aegis was closed on during the RCON login', async () => {
    const login = rcon.loginResult;
    // A login that never answers.
    rcon.loginResult = new Promise(() => undefined) as unknown as typeof login;
    await advanceTo(at(12, 0));
    scheduler.close();
    await lifecycle.close();
    expect(row()).toMatchObject({ pendingStopAt: NOON, pendingStopScheduleId: NOON_ID });

    vi.setSystemTime(at(12, 0, 31));
    rcon.loginResult = login;
    lifecycle = createLifecycle();
    await lifecycle.reconcile();
    await vi.advanceTimersByTimeAsync(1);

    expect(shutdowns()).toBe(0);
    expect(row()).toMatchObject({ status: 'running', pendingStopAt: null });
  });
});
