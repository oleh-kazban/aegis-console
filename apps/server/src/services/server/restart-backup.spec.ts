import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SERVER_RESTART_FAILED_EVENT } from '@aegis/api-contracts';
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

/** The backup between the stop and the start of a scheduled restart (DSM-00244). */
describe('Backup before a scheduled restart', () => {
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let rcon: FakeRconSessions;
  let broadcast: ReturnType<typeof vi.fn>;
  let lifecycle: ServerLifecycleService;
  let scheduler: RestartSchedulerService;
  let schedules: RestartScheduleService;
  let backup: ReturnType<typeof vi.fn<(serverId: string) => Promise<void>>>;
  let finishBackup: () => void;

  const row = (): Server =>
    dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get() as Server;
  const pid = () => row().processPid as number;
  const spawns = () => processes.spawnCalls.length;
  const advanceTo = (time: number) => vi.advanceTimersByTimeAsync(time - Date.now());
  const setBackup = (on: boolean) =>
    schedules.update(row(), schedules.findInServer(SERVER_ID, NOON_ID) as never, { backup: on });

  const createLifecycle = (stopTimeoutMs = 60_000) =>
    new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: vi.fn() },
        rcon: rcon.factory,
        backupBeforeRestart: backup,
      },
      {
        readyPollMs: 10,
        readinessProbe: async () => true,
        stopTimeoutMs,
        pollIntervalMs: 24 * 3_600_000,
        platform: 'linux',
        broadcast,
      },
    );

  const createScheduler = () => new RestartSchedulerService({ db: dbInstance.db, lifecycle });

  async function exitProcess() {
    processes.exit(pid());
    await vi.advanceTimersByTimeAsync(1_000);
  }

  /** A running server with the 12:00 time, inside its countdown at 11:56. */
  async function countdown() {
    await lifecycle.start(SERVER_ID);
    await vi.advanceTimersByTimeAsync(10);
    scheduler.start();
    await advanceTo(at(11, 56));
    expect(row().pendingStopScheduleId).toBe(NOON_ID);
    rcon.commands.length = 0;
  }

  /** The scheduled stop has happened and the process is gone. */
  async function scheduledStop() {
    await countdown();
    await advanceTo(at(12, 0));
    await exitProcess();
  }

  beforeEach(() => {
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
        backupBefore: true,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    processes = new FakeProcessManager();
    rcon = new FakeRconSessions();
    broadcast = vi.fn();
    finishBackup = () => undefined;
    backup = vi.fn(() => new Promise<void>(resolve => (finishBackup = resolve)));
    lifecycle = createLifecycle();
    scheduler = createScheduler();
    schedules = new RestartScheduleService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      lifecycle,
    });
  });

  afterEach(async () => {
    scheduler.close();
    await lifecycle.close();
    dbInstance.close();
    vi.useRealTimers();
  });

  it('takes one backup after the stop and starts the server only when it ends', async () => {
    await scheduledStop();

    expect(backup.mock.calls).toEqual([[SERVER_ID]]);
    expect(row().status).toBe('stopped');
    expect(spawns()).toBe(1);

    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(spawns()).toBe(1);

    finishBackup();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(row()).toMatchObject({ status: 'running', restartRequested: false });
    expect(spawns()).toBe(2);
  });

  it('takes the backup when the stop watchdog ends the server', async () => {
    await lifecycle.close();
    lifecycle = createLifecycle(1_000);
    scheduler = createScheduler();
    await countdown();

    await advanceTo(at(12, 0, 5));

    expect(processes.killCalls).toHaveLength(1);
    expect(backup).toHaveBeenCalledTimes(1);
    expect(spawns()).toBe(1);
    finishBackup();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(spawns()).toBe(2);
  });

  it.each([
    ['on to off', true, false, 0],
    ['off to on', false, true, 1],
  ])(
    'switching %s during the countdown keeps it, sends nothing and applies the new value',
    async (_case, before, after, calls) => {
      await setBackup(before);
      await countdown();

      await setBackup(after);

      expect(row()).toMatchObject({ pendingStopScheduleId: NOON_ID });
      expect(rcon.commands).toEqual([]);
      await advanceTo(at(12, 0));
      await exitProcess();
      expect(backup).toHaveBeenCalledTimes(calls);
      expect(rcon.commands.filter(command => command === '#shutdown')).toHaveLength(1);
    },
  );

  it.each([
    ['on', false, true, 1],
    ['off', true, false, 0],
  ])(
    'applies a switch turned %s while the server is stopping',
    async (_case, before, after, calls) => {
      await setBackup(before);
      await countdown();
      await advanceTo(at(12, 0));
      expect(row().status).toBe('stopping');

      await setBackup(after);
      await exitProcess();

      expect(backup).toHaveBeenCalledTimes(calls);
    },
  );

  it('does not repeat the run when the switch changes while the backup runs', async () => {
    await scheduledStop();

    await setBackup(false);
    finishBackup();
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(backup).toHaveBeenCalledTimes(1);
    expect(spawns()).toBe(2);
    expect(rcon.commands.filter(command => command === '#shutdown')).toHaveLength(1);
  });

  it('starts straight away with the switch off', async () => {
    await setBackup(false);

    await scheduledStop();

    expect(backup).not.toHaveBeenCalled();
    expect(spawns()).toBe(2);
  });

  it('takes none when the schedule was deleted before the server stopped', async () => {
    await countdown();
    await advanceTo(at(12, 0));
    dbInstance.db.delete(serverRestartSchedules).run();

    await exitProcess();

    expect(backup).not.toHaveBeenCalled();
    expect(spawns()).toBe(2);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['a manual restart', () => lifecycle.restart(SERVER_ID)],
    [
      'a delayed restart',
      async () => {
        await lifecycle.cancelPendingStop(SERVER_ID);
        await lifecycle.restart(SERVER_ID, { delaySec: 60 });
      },
    ],
    ['a manual stop', () => lifecycle.gracefulStop(SERVER_ID)],
    [
      'a delayed stop',
      async () => {
        await lifecycle.cancelPendingStop(SERVER_ID);
        await lifecycle.gracefulStop(SERVER_ID, { delaySec: 60 });
      },
    ],
    ['a force stop', () => lifecycle.forceStop(SERVER_ID)],
    ['a crash before the scheduled stop', async () => undefined],
  ])('takes no backup for %s', async (_case, action) => {
    await countdown();

    await action();
    await vi.advanceTimersByTimeAsync(90_000);
    if (processes.alive.size > 0) await exitProcess();

    expect(backup).not.toHaveBeenCalled();
  });

  it('takes no backup for a cancelled run, nor for a later manual restart', async () => {
    await countdown();
    await lifecycle.cancelPendingStop(SERVER_ID);
    await advanceTo(at(12, 5));
    await lifecycle.restart(SERVER_ID);
    await exitProcess();

    expect(backup).not.toHaveBeenCalled();
  });

  it('takes no backup for a manual restart after a scheduled one', async () => {
    await scheduledStop();
    finishBackup();
    await vi.advanceTimersByTimeAsync(1_000);

    await lifecycle.restart(SERVER_ID);
    await exitProcess();

    expect(backup).toHaveBeenCalledTimes(1);
    expect(spawns()).toBe(3);
  });

  it('takes no backup for a run skipped because the server was not running', async () => {
    scheduler.start();

    await advanceTo(at(12, 5));

    expect(backup).not.toHaveBeenCalled();
    expect(spawns()).toBe(0);
  });

  it('does not start a second time when an operator got there first', async () => {
    await scheduledStop();
    await lifecycle.start(SERVER_ID);
    await vi.advanceTimersByTimeAsync(10);

    finishBackup();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(spawns()).toBe(2);
    expect(broadcast.mock.calls.filter(([event]) => event === SERVER_RESTART_FAILED_EVENT)).toEqual(
      [],
    );
  });

  /** A new Aegis over the same database. */
  async function reboot() {
    scheduler.close();
    lifecycle = createLifecycle();
    await lifecycle.reconcile();
    await vi.advanceTimersByTimeAsync(1_000);
  }

  it('leaves the start owed when Aegis closes during the backup, then starts without one', async () => {
    await scheduledStop();
    lifecycle.beginClose();
    finishBackup();
    await vi.advanceTimersByTimeAsync(1_000);
    await lifecycle.close();
    expect(spawns()).toBe(1);

    await reboot();

    expect(backup).toHaveBeenCalledTimes(1);
    expect(spawns()).toBe(2);
    expect(row()).toMatchObject({ status: 'running', restartRequested: false });
  });

  it('starts the server after a crash during the backup, once and without a new backup', async () => {
    await scheduledStop();

    // No close: the process is simply gone, with its backup.
    await reboot();

    expect(backup).toHaveBeenCalledTimes(1);
    expect(spawns()).toBe(2);
  });

  it('does not start a stopped server on boot when no start is owed', async () => {
    await reboot();

    expect(spawns()).toBe(0);
    expect(row().status).toBe('stopped');
  });
});
