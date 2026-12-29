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
const OTHER_ID = '33333333-3333-4333-8333-333333333333';
const SKIPPED_LATE = 'Scheduled restart skipped: its time had already passed';

const at = (hour: number, minute: number, second = 0): number =>
  new Date(2026, 11, 13, hour, minute, second).getTime();

/** Scheduler, schedule CRUD and the real lifecycle service on fake timers, RCON and processes. */
describe('Daily restart scheduling with the server lifecycle (DSM-00241)', () => {
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let rcon: FakeRconSessions;
  let broadcast: ReturnType<typeof vi.fn>;
  let logger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let lifecycle: ServerLifecycleService;
  let scheduler: RestartSchedulerService;
  let schedules: RestartScheduleService;
  let pid: number;

  const row = (): Server =>
    dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get() as Server;
  const advanceTo = (time: number) => vi.advanceTimersByTimeAsync(time - Date.now());
  const shutdowns = () => rcon.commands.filter(command => command === '#shutdown').length;
  const says = () => rcon.commands.filter(command => command.startsWith('say '));
  const serverRow = () => ({ ...row() });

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
        // Exits arrive through `exited`; polling for them only adds fake-clock steps.
        pollIntervalMs: 24 * 3_600_000,
        platform: 'linux',
        logger,
        broadcast,
      },
    );

  const createScheduler = () =>
    new RestartSchedulerService({ db: dbInstance.db, lifecycle, broadcast, logger });

  function addSchedule(id: string, timeOfDay: string) {
    const ts = new Date(at(0, 0));
    dbInstance.db
      .insert(serverRestartSchedules)
      .values({
        id,
        serverId: SERVER_ID,
        timeOfDay,
        enabled: true,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
  }

  const schedule = (id = NOON_ID) => {
    const found = schedules.findInServer(SERVER_ID, id);
    if (!found) throw new Error('schedule missing');
    return found;
  };

  /** Skips idle hours: timers keep their remaining delay, so only the wall clock moves. */
  const jumpTo = (time: number) => vi.setSystemTime(time);

  /** A running server and a polling scheduler, exactly at `time`. */
  async function boot(time: number, warningMinutes: number[] = [5]) {
    vi.setSystemTime(time - 10);
    dbInstance.db.update(servers).set({ playerWarningMinutes: warningMinutes }).run();
    const started = await lifecycle.start(SERVER_ID);
    pid = started.processPid as number;
    await vi.advanceTimersByTimeAsync(10);
    expect(row().status).toBe('running');
    rcon.commands.length = 0;
    scheduler.start();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at(0, 0));
    dbInstance = initDatabase({ dbPath: ':memory:' });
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
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .run();
    processes = new FakeProcessManager();
    rcon = new FakeRconSessions();
    broadcast = vi.fn();
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    lifecycle = createLifecycle();
    scheduler = createScheduler();
    schedules = new RestartScheduleService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      lifecycle,
    });
    addSchedule(NOON_ID, '12:00');
  });

  afterEach(async () => {
    scheduler.close();
    await lifecycle.close();
    dbInstance.close();
    vi.useRealTimers();
  });

  it('counts down with say from the configured warning minutes and restarts at the time', async () => {
    await boot(at(11, 54));

    await advanceTo(at(11, 54, 59));
    expect(says()).toEqual([]);

    await advanceTo(at(11, 55));
    expect(says()).toEqual([expect.stringMatching(/5 minutes/)]);

    await advanceTo(at(11, 59, 59));
    expect(shutdowns()).toBe(0);

    await advanceTo(at(12, 0));
    expect(shutdowns()).toBe(1);
    expect(row()).toMatchObject({ status: 'stopping', restartRequested: true });

    processes.exit(pid);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(row().status).toBe('running');
    expect(processes.spawnCalls).toHaveLength(2);
  });

  it('reports a failed first warning once, retries every poll and restarts at the time', async () => {
    await boot(at(11, 54));
    rcon.loginResult = { ok: false, error: 'timeout', message: 'No answer.' };

    await advanceTo(at(11, 59));

    expect(rcon.targets.length).toBeGreaterThan(20);
    expect(broadcast.mock.calls.filter(([event]) => event === SERVER_RESTART_FAILED_EVENT)).toEqual(
      [[SERVER_RESTART_FAILED_EVENT, expect.objectContaining({ phase: 'stop' })]],
    );
    expect(logger.error).toHaveBeenCalledTimes(1);

    await advanceTo(at(11, 59, 55));
    rcon.loginResult = { ok: true };
    await advanceTo(at(12, 0));
    expect(shutdowns()).toBe(1);
  });

  it.each([
    ['30 s late still restarts', 30_000, 1],
    ['more than 30 s late is dropped', 30_001, 0],
  ])('a countdown that fires after a sleep %s', async (_label, sleptMs, expected) => {
    await boot(at(11, 54));
    await advanceTo(at(11, 56));
    const remaining = at(12, 0) - Date.now();

    vi.setSystemTime(Date.now() + sleptMs);
    await vi.advanceTimersByTimeAsync(remaining);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(shutdowns()).toBe(expected);
    expect(row()).toMatchObject({ pendingStopAt: null, pendingStopScheduleId: null });
  });

  it.each([
    ['drops an overdue scheduled countdown', NOON_ID, 0],
    ['still runs an overdue manual delayed restart', null, 1],
  ])('after a boot %s', async (_label, scheduleId, expected) => {
    await boot(at(11, 54));
    scheduler.close();
    await lifecycle.restart(SERVER_ID, { delaySec: 600, scheduleId: scheduleId ?? undefined });
    await lifecycle.close();

    vi.setSystemTime(at(15, 0));
    lifecycle = createLifecycle();
    await lifecycle.reconcile();
    await vi.advanceTimersByTimeAsync(1);

    expect(shutdowns()).toBe(expected);
    expect(row().pendingStopAt).toBeNull();
  });

  it('skips a run missed while Aegis was closed and restarts at the next time', async () => {
    addSchedule(OTHER_ID, '18:00');
    await boot(at(15, 0));

    await advanceTo(at(15, 1));
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ scheduleId: NOON_ID }),
      SKIPPED_LATE,
    );
    jumpTo(at(17, 54));
    await advanceTo(at(17, 54, 59));
    expect(rcon.commands).toEqual([]);

    await advanceTo(at(18, 0));
    expect(shutdowns()).toBe(1);
  });

  it.each([
    ['editing its time', () => schedules.update(serverRow(), schedule(), { timeOfDay: '13:00' })],
    ['disabling it', () => schedules.update(serverRow(), schedule(), { enabled: false })],
    ['deleting it', () => schedules.remove(schedule())],
  ])('%s cancels the pending countdown with the cancel notice', async (_label, change) => {
    await boot(at(11, 54));
    await advanceTo(at(11, 56));
    expect(row().pendingStopScheduleId).toBe(NOON_ID);

    await change();
    await vi.advanceTimersByTimeAsync(0);

    expect(row()).toMatchObject({ pendingStopAt: null, restartRequested: false });
    expect(says().at(-1)).toContain('cancelled');
    await advanceTo(at(12, 5));
    expect(shutdowns()).toBe(0);
  });

  it('counts down again for the new time after an edit', async () => {
    await boot(at(11, 54));
    await advanceTo(at(11, 56));

    await schedules.update(serverRow(), schedule(), { timeOfDay: '12:30' });
    jumpTo(at(12, 24));
    await advanceTo(at(12, 30));

    expect(shutdowns()).toBe(1);
  });

  it('keeps the countdown when the save changes nothing', async () => {
    await boot(at(11, 54));
    await advanceTo(at(11, 56));

    await schedules.update(serverRow(), schedule(), { timeOfDay: '12:00', enabled: true });
    await advanceTo(at(12, 0));

    expect(shutdowns()).toBe(1);
  });

  it('never cancels a manual delayed restart when a schedule is removed', async () => {
    await boot(at(11, 54));
    await lifecycle.restart(SERVER_ID, { delaySec: 600 });

    await schedules.remove(schedule());

    expect(row().pendingStopAt).toEqual(new Date(at(12, 4)));
  });

  it('keeps an operator-cancelled countdown cancelled, also after Aegis restarts', async () => {
    await boot(at(11, 54));
    await advanceTo(at(11, 56));
    await lifecycle.cancelPendingStop(SERVER_ID);

    await advanceTo(at(11, 57));
    scheduler.close();
    scheduler = createScheduler();
    scheduler.start();
    await advanceTo(at(12, 5));

    expect(row().pendingStopAt).toBeNull();
    expect(shutdowns()).toBe(0);
  });

  it('reports nothing when the countdown is cancelled while its failing warning is sent', async () => {
    await boot(at(11, 54));
    rcon.commandResult = { ok: false, error: 'timeout', message: 'No answer.' };
    rcon.onLogin = () => {
      rcon.onLogin = null;
      void lifecycle.cancelPendingStop(SERVER_ID);
    };

    await advanceTo(at(11, 58));

    expect(logger.error).not.toHaveBeenCalled();
    expect(row().pendingStopAt).toBeNull();
    // One failed warning and one cancel notice: no retry.
    expect(says()).toHaveLength(2);
  });

  it('starts the countdown with the remaining time once a manual restart is cancelled', async () => {
    await boot(at(11, 27), [30]);
    await advanceTo(at(11, 28));
    await lifecycle.restart(SERVER_ID, { delaySec: 600 });

    await advanceTo(at(11, 33));
    expect(row().pendingStopScheduleId).toBeNull();
    await lifecycle.cancelPendingStop(SERVER_ID);
    await advanceTo(at(11, 33, 10));

    expect(row()).toMatchObject({
      pendingStopAt: new Date(at(12, 0)),
      pendingStopScheduleId: NOON_ID,
    });
  });

  it('runs a second time ten minutes after the first one', async () => {
    addSchedule(OTHER_ID, '12:10');
    await boot(at(11, 27), [30]);

    await advanceTo(at(11, 45));
    expect(row().pendingStopScheduleId).toBe(NOON_ID);

    await advanceTo(at(12, 0));
    processes.exit(pid);
    await advanceTo(at(12, 1));
    expect(row()).toMatchObject({
      pendingStopAt: new Date(at(12, 10)),
      pendingStopScheduleId: OTHER_ID,
    });

    await advanceTo(at(12, 10));
    expect(shutdowns()).toBe(2);
  });
});
