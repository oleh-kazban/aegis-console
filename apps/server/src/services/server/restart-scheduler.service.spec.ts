import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SERVER_RESTART_FAILED_EVENT,
  SERVER_STATUS,
  type ServerRestartFailedEventDto,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  initDatabase,
  serverRestartSchedules,
  servers,
} from '@aegis/database';

import {
  type RestartExecutor,
  RestartSchedulerService,
  type SchedulerLogger,
} from './restart-scheduler.service';
import { LifecycleError } from './server-lifecycle.service';

/** Local wall-clock timestamp on 2026-12-13 (or another day offset) for deterministic tests. */
function localTime(hour: number, minute: number, second = 0, day = 13): number {
  return new Date(2026, 11, day, hour, minute, second, 0).getTime();
}

describe('RestartSchedulerService (DSM-00241, DSM-00242)', () => {
  let dbInstance: DatabaseInstance;
  let now: number;
  let restartCalls: { serverId: string; delaySec?: number }[];
  let executor: RestartExecutor;
  let logger: SchedulerLogger;
  let broadcasts: { event: string; data: ServerRestartFailedEventDto }[];

  const serverId = '11111111-1111-4111-a111-111111111111';
  const scheduleId = '22222222-2222-4222-8222-222222222222';

  function seedServer(overrides: Partial<typeof servers.$inferInsert> = {}) {
    const ts = new Date(localTime(0, 0));
    dbInstance.db
      .insert(servers)
      .values({
        id: serverId,
        name: 'DayZ Chernarus',
        status: SERVER_STATUS.RUNNING,
        installPath: '/opt/dayz',
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        playerWarningMinutes: [30, 20, 15, 10, 5, 4, 3, 2],
        createdAt: ts,
        updatedAt: ts,
        ...overrides,
      })
      .run();
  }

  function seedSchedule(overrides: Partial<typeof serverRestartSchedules.$inferInsert> = {}) {
    const ts = new Date(localTime(0, 0));
    dbInstance.db
      .insert(serverRestartSchedules)
      .values({
        id: scheduleId,
        serverId,
        timeOfDay: '12:00',
        enabled: true,
        createdAt: ts,
        updatedAt: ts,
        ...overrides,
      })
      .run();
  }

  function createScheduler(intervalMs = 10_000) {
    return new RestartSchedulerService({
      db: dbInstance.db,
      lifecycle: executor,
      broadcast: (event, data) => broadcasts.push({ event, data }),
      logger,
      clock: () => now,
      intervalMs,
    });
  }

  beforeEach(() => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    now = localTime(11, 0);
    restartCalls = [];
    broadcasts = [];
    executor = {
      restart: vi.fn(async (id, options) => {
        restartCalls.push({ serverId: id, delaySec: options?.delaySec });
        const row = dbInstance.db.select().from(servers).where(eq(servers.id, id)).get();
        if (!row) throw new Error('Server not found');
        return row;
      }),
    };
    logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    dbInstance.close();
  });

  it('triggers lifecycle.restart with the remaining warning lead time when entering the window', async () => {
    seedServer({ playerWarningMinutes: [30, 15, 5] });
    seedSchedule({ timeOfDay: '12:00', enabled: true });

    const scheduler = createScheduler();

    // 11:29 — outside 30-min lead window: nothing happens
    now = localTime(11, 29, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([]);

    // 11:30 — enters 30-min lead window: triggers delayed restart for 1800 s
    now = localTime(11, 30, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([{ serverId, delaySec: 1800 }]);

    // Subsequent ticks for the same occurrence (even if operator cancelled it) do NOT re-trigger
    now = localTime(11, 35, 0);
    await scheduler.tick();
    expect(restartCalls).toHaveLength(1);
  });

  it('uses the mandatory 1-minute final warning lead when playerWarningMinutes is empty', async () => {
    seedServer({ playerWarningMinutes: [] });
    seedSchedule({ timeOfDay: '12:00', enabled: true });

    const scheduler = createScheduler();

    now = localTime(11, 58, 30);
    await scheduler.tick();
    expect(restartCalls).toEqual([]);

    now = localTime(11, 59, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([{ serverId, delaySec: 60 }]);
  });

  it('handles cross-midnight warning windows (23:30 for a 00:00 restart)', async () => {
    now = localTime(23, 0);
    seedServer({ playerWarningMinutes: [30, 10, 5] });
    seedSchedule({ timeOfDay: '00:00', enabled: true });

    const scheduler = createScheduler();

    now = localTime(23, 29, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([]);

    now = localTime(23, 30, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([{ serverId, delaySec: 1800 }]);
  });

  it('does not trigger disabled schedules', async () => {
    seedServer();
    seedSchedule({ timeOfDay: '12:00', enabled: false });

    const scheduler = createScheduler();
    now = localTime(11, 30, 0);
    await scheduler.tick();
    now = localTime(12, 0, 5);
    await scheduler.tick();

    expect(restartCalls).toEqual([]);
  });

  it('skips and logs once when a stopped server crosses its scheduled time, but triggers if started before the slot', async () => {
    seedServer({ status: SERVER_STATUS.STOPPED, playerWarningMinutes: [15] });
    seedSchedule({ timeOfDay: '12:00', enabled: true });

    const scheduler = createScheduler();

    // Still stopped at 11:50 — waits without marking skipped yet
    now = localTime(11, 50, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([]);
    expect(logger.info).not.toHaveBeenCalled();

    // Still stopped when 12:00 crosses — logs skipped once
    now = localTime(12, 0, 5);
    await scheduler.tick();
    expect(restartCalls).toEqual([]);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ serverId, scheduleId, timeOfDay: '12:00', status: 'stopped' }),
      'Scheduled restart skipped: server is not running',
    );

    // Next tick does not log again
    now = localTime(12, 0, 15);
    await scheduler.tick();
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('triggers with remaining delay if a stopped server starts during the warning window', async () => {
    seedServer({ status: SERVER_STATUS.STOPPED, playerWarningMinutes: [30] });
    seedSchedule({ timeOfDay: '12:00', enabled: true });

    const scheduler = createScheduler();

    now = localTime(11, 35, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([]);

    // Operator starts the server at 11:45
    dbInstance.db
      .update(servers)
      .set({ status: SERVER_STATUS.RUNNING })
      .where(eq(servers.id, serverId))
      .run();

    now = localTime(11, 45, 0);
    await scheduler.tick();
    expect(restartCalls).toEqual([{ serverId, delaySec: 900 }]);
  });

  it('waits out a pending stop or restart and skips the run only at its time', async () => {
    seedServer({
      status: SERVER_STATUS.RUNNING,
      pendingStopAt: new Date(localTime(11, 55)),
      pendingStopRequestedAt: new Date(localTime(11, 25)),
      restartRequested: false,
      playerWarningMinutes: [30],
    });
    seedSchedule({ timeOfDay: '12:00', enabled: true });

    const scheduler = createScheduler();

    now = localTime(11, 30, 0);
    await scheduler.tick();

    expect(restartCalls).toEqual([]);
    expect(logger.info).not.toHaveBeenCalled();

    now = localTime(12, 0, 5);
    await scheduler.tick();

    expect(restartCalls).toEqual([]);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ serverId, scheduleId, timeOfDay: '12:00' }),
      'Scheduled restart skipped: stop or restart already pending',
    );
  });

  it('never replays runs missed while Aegis was down', async () => {
    // Aegis starts at 12:05 after missing the 12:00 slot
    now = localTime(12, 5, 0);
    seedServer();
    seedSchedule({ timeOfDay: '12:00', enabled: true });

    const scheduler = createScheduler();
    await scheduler.tick();

    now = localTime(12, 5, 10);
    await scheduler.tick();
    expect(restartCalls).toEqual([]);
  });

  it('logs and broadcasts server.restart.failed once when lifecycle.restart keeps failing', async () => {
    seedServer({ playerWarningMinutes: [10] });
    seedSchedule({ timeOfDay: '12:00', enabled: true });
    executor = {
      restart: vi.fn(async () => {
        throw new LifecycleError('SERVER_RCON_NOT_CONFIGURED', 'No RCON password');
      }),
    };

    const scheduler = createScheduler();

    now = localTime(11, 50, 0);
    await scheduler.tick();

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId,
        scheduleId,
        errorCode: 'SERVER_RCON_NOT_CONFIGURED',
      }),
      'Scheduled restart failed',
    );
    expect(broadcasts).toEqual([
      {
        event: SERVER_RESTART_FAILED_EVENT,
        data: {
          serverId,
          phase: 'stop',
          errorCode: 'SERVER_RCON_NOT_CONFIGURED',
          message: 'No RCON password',
        },
      },
    ]);

    // Retries on the next tick without reporting again
    now = localTime(11, 50, 10);
    await scheduler.tick();
    expect(executor.restart).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(broadcasts).toHaveLength(1);
  });

  it('triggers on timer when start() is called and stops cleanly on close()', async () => {
    vi.useFakeTimers();
    now = localTime(11, 30, 0);
    seedServer({ playerWarningMinutes: [30] });
    seedSchedule({ timeOfDay: '12:00', enabled: true });

    const scheduler = createScheduler(5_000);
    scheduler.start();
    // Calling start() twice is a no-op
    scheduler.start();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(restartCalls).toEqual([{ serverId, delaySec: 1800 }]);

    scheduler.close();
    // Further timer ticks after close do not run
    now = localTime(11, 30, 0, 14);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(restartCalls).toHaveLength(1);
  });

  describe('onTriggered (audit AC-3)', () => {
    function createWith(onTriggered: ReturnType<typeof vi.fn>) {
      return new RestartSchedulerService({
        db: dbInstance.db,
        lifecycle: executor,
        logger,
        clock: () => now,
        onTriggered,
      });
    }
    async function runThroughSlot(scheduler: RestartSchedulerService) {
      for (const [hour, minute] of [
        [11, 30],
        [11, 35],
        [12, 1],
      ]) {
        now = localTime(hour, minute);
        await scheduler.tick();
      }
    }

    it('reports an accepted restart once, with its server and schedule', async () => {
      seedServer({ playerWarningMinutes: [30] });
      seedSchedule();
      const onTriggered = vi.fn();

      await runThroughSlot(createWith(onTriggered));

      expect(onTriggered.mock.calls).toEqual([
        [{ serverId, scheduleId, timeOfDay: '12:00', delaySec: 1800 }],
      ]);
    });

    it('reports nothing for a skipped restart', async () => {
      seedServer({ status: SERVER_STATUS.STOPPED, playerWarningMinutes: [30] });
      seedSchedule();
      const onTriggered = vi.fn();

      await runThroughSlot(createWith(onTriggered));

      expect(onTriggered).not.toHaveBeenCalled();
    });

    it('reports nothing when the restart is refused', async () => {
      seedServer({ playerWarningMinutes: [30] });
      seedSchedule();
      executor = {
        restart: vi.fn(async () => {
          throw new LifecycleError('SERVER_TRANSITION_IN_PROGRESS', 'busy');
        }),
      };
      const onTriggered = vi.fn();

      await runThroughSlot(createWith(onTriggered));

      expect(executor.restart).toHaveBeenCalled();
      expect(onTriggered).not.toHaveBeenCalled();
    });
  });
});
