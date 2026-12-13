import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SERVER_STATUS } from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  initDatabase,
  type Server,
  serverRestartSchedules,
  servers,
} from '@aegis/database';

import { RestartSchedulerService } from './restart-scheduler.service';

const FIRST = '11111111-1111-4111-a111-111111111111';
const SECOND = '44444444-4444-4444-a444-444444444444';

const at = (hour: number, minute: number, second = 0): number =>
  new Date(2026, 11, 13, hour, minute, second).getTime();

describe('RestartSchedulerService resilience (DSM-00241)', () => {
  let dbInstance: DatabaseInstance;
  let restart: ReturnType<typeof vi.fn<(serverId: string) => Promise<Server>>>;
  let broadcast: ReturnType<typeof vi.fn>;
  let logger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let scheduler: RestartSchedulerService;

  function addServer(id: string, port: number) {
    const ts = new Date(at(0, 0));
    dbInstance.db
      .insert(servers)
      .values({
        id,
        name: id,
        status: SERVER_STATUS.RUNNING,
        installPath: `/opt/${port}`,
        profilePath: 'profiles',
        missionPath: 'mpmissions/x',
        gamePort: port,
        queryPort: port + 1,
        rconPort: port + 2,
        playerWarningMinutes: [30],
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
  }

  function addSchedule(id: string, serverId: string, timeOfDay: string) {
    const ts = new Date(at(0, 0));
    dbInstance.db
      .insert(serverRestartSchedules)
      .values({ id, serverId, timeOfDay, enabled: true, createdAt: ts, updatedAt: ts })
      .run();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at(11, 30));
    dbInstance = initDatabase({ dbPath: ':memory:' });
    addServer(FIRST, 2302);
    addSchedule('s1', FIRST, '12:00');
    restart = vi.fn(async () => ({}) as Server);
    broadcast = vi.fn();
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    scheduler = new RestartSchedulerService({
      db: dbInstance.db,
      lifecycle: { restart },
      broadcast,
      logger,
    });
  });

  afterEach(() => {
    scheduler.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
    dbInstance.close();
  });

  it('a hanging server delays no other server and is not asked twice', async () => {
    addServer(SECOND, 2402);
    addSchedule('s2', SECOND, '12:05');
    restart.mockImplementation(id =>
      id === FIRST ? new Promise<Server>(() => undefined) : Promise.resolve({} as Server),
    );
    scheduler.start();

    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(restart.mock.calls.map(([id]) => id)).toEqual([FIRST, SECOND]);
  });

  it('logs a failing poll and keeps polling', async () => {
    const failure = new Error('database is locked');
    vi.spyOn(dbInstance.db, 'select').mockImplementationOnce(() => {
      throw failure;
    });
    scheduler.start();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(logger.error).toHaveBeenCalledWith({ err: failure }, 'Restart schedule check failed');
    expect(restart).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('logs a failure while checking one server and retries it on the next poll', async () => {
    const select = dbInstance.db.select.bind(dbInstance.db);
    const failure = new Error('disk I/O error');
    vi.spyOn(dbInstance.db, 'select')
      .mockImplementationOnce(() => select())
      .mockImplementationOnce(() => {
        throw failure;
      });

    await expect(scheduler.tick()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, serverId: FIRST },
      'Restart schedule check failed',
    );

    await scheduler.tick();
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('reports a failure without an error code or message under a generic one', async () => {
    restart.mockRejectedValue('boom');

    await scheduler.tick();

    expect(broadcast).toHaveBeenCalledWith(expect.any(String), {
      serverId: FIRST,
      phase: 'stop',
      errorCode: 'SERVER_STOP_FAILED',
      message: 'Unknown scheduled restart error.',
    });
  });

  it.each([
    ['disabled', { enabled: false }],
    ['moved to another time', { timeOfDay: '15:00' }],
    ['already handled', { lastHandledAt: new Date(at(12, 10)) }],
  ])('leaves out a time %s while the same poll is running', async (_label, change) => {
    addSchedule('s2', FIRST, '12:10');
    vi.setSystemTime(at(11, 45));
    restart.mockImplementationOnce(async () => {
      dbInstance.db
        .update(serverRestartSchedules)
        .set(change)
        .where(eq(serverRestartSchedules.id, 's2'))
        .run();
      return {} as Server;
    });

    await scheduler.tick();

    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('stops evaluating and polling once closed in the middle of a poll', async () => {
    addSchedule('s2', FIRST, '12:10');
    vi.setSystemTime(at(11, 45));
    restart.mockImplementation(async () => {
      scheduler.close();
      return {} as Server;
    });
    scheduler.start();

    await vi.advanceTimersByTimeAsync(60_000);
    await scheduler.tick();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(restart).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['created, enabled or edited at its time', at(12, 0), at(11, 0)],
    ['saved after its time', at(12, 0, 2), at(11, 0)],
    ['Aegis started at its time', at(0, 0), at(12, 0)],
  ])('skips a due run when %s', async (_label, savedAt, startedAt) => {
    dbInstance.db
      .update(serverRestartSchedules)
      .set({ updatedAt: new Date(savedAt) })
      .run();
    vi.setSystemTime(startedAt);
    scheduler.start();
    vi.setSystemTime(at(12, 0, 5));

    await scheduler.tick();

    expect(restart).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ scheduleId: 's1' }),
      'Scheduled restart skipped: its time had already passed',
    );
  });

  it.each([
    ['30 s late', at(12, 0, 30), 1],
    ['more than 30 s late', at(12, 0, 31), 0],
  ])('a poll that arrives %s', async (_label, pollAt, expected) => {
    vi.setSystemTime(at(11, 0));
    scheduler.start();
    vi.setSystemTime(pollAt);

    await scheduler.tick();

    expect(restart).toHaveBeenCalledTimes(expected);
  });

  it("reports yesterday's run as skipped when the computer slept across midnight", async () => {
    vi.setSystemTime(at(11, 0));
    dbInstance.db.update(serverRestartSchedules).set({ timeOfDay: '23:00' }).run();
    scheduler.start();
    vi.setSystemTime(at(25, 0));

    await scheduler.tick();

    expect(restart).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ timeOfDay: '23:00' }),
      'Scheduled restart skipped: its time had already passed',
    );
  });

  it('still logs the skipped run after a poll that failed just before midnight', async () => {
    vi.setSystemTime(at(23, 58));
    dbInstance.db.update(serverRestartSchedules).set({ timeOfDay: '23:59' }).run();
    scheduler.start();
    vi.setSystemTime(at(23, 59, 40));
    vi.spyOn(dbInstance.db, 'select').mockImplementationOnce(() => {
      throw new Error('database is locked');
    });
    await expect(scheduler.tick()).rejects.toThrow('database is locked');
    vi.setSystemTime(at(24, 0, 40));

    await scheduler.tick();

    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ timeOfDay: '23:59' }),
      'Scheduled restart skipped: its time had already passed',
    );
  });
});
