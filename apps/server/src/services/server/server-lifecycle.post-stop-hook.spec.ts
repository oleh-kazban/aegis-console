import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, type Server, servers } from '@aegis/database';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { FakeRconSessions } from './__fixtures__/fake-rcon-session';
import { ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const WINDOW = 10;
const STOP_TIMEOUT = 2_000;
const POLL = 500;

describe('ServerLifecycleService post-stop hook (DSM-00386)', () => {
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let logger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let onServerStopped: ReturnType<typeof vi.fn<(serverId: string) => Promise<void>>>;
  let service: ServerLifecycleService;

  const row = (): Server =>
    dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get() as Server;
  const setRow = (values: Partial<Server>) =>
    dbInstance.db.update(servers).set(values).where(eq(servers.id, SERVER_ID)).run();
  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  };

  function createService(hook?: (serverId: string) => Promise<void>): ServerLifecycleService {
    return new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: vi.fn() },
        rcon: new FakeRconSessions().factory,
      },
      {
        readyPollMs: WINDOW,
        readinessProbe: async () => true,
        stopTimeoutMs: STOP_TIMEOUT,
        pollIntervalMs: POLL,
        platform: 'linux',
        logger,
        onServerStopped: hook,
      },
    );
  }

  /** Starts the fake process and lets the server answer: status `running`. */
  async function runningServer(): Promise<number> {
    const started = await service.start(SERVER_ID);
    await vi.advanceTimersByTimeAsync(WINDOW);
    expect(row().status).toBe('running');
    return started.processPid as number;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    dbInstance = initDatabase({ dbPath: ':memory:' });
    const now = new Date();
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
        createdAt: now,
        updatedAt: now,
      })
      .run();
    processes = new FakeProcessManager();
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    onServerStopped = vi.fn<(serverId: string) => Promise<void>>().mockResolvedValue(undefined);
    service = createService(onServerStopped);
  });

  afterEach(async () => {
    await service.close();
    dbInstance.close();
    vi.useRealTimers();
  });

  it('runs once after a graceful stop, only when the process has exited', async () => {
    const pid = await runningServer();
    await service.gracefulStop(SERVER_ID);
    expect(onServerStopped).not.toHaveBeenCalled();

    processes.exit(pid, { code: 0, signal: null });
    await flush();

    expect(row().status).toBe('stopped');
    expect(onServerStopped.mock.calls).toEqual([[SERVER_ID]]);
  });

  it('runs after a force stop', async () => {
    await runningServer();
    await service.forceStop(SERVER_ID);
    await flush();
    expect(onServerStopped.mock.calls).toEqual([[SERVER_ID]]);
  });

  it('runs after the watchdog kills a process that ignored #shutdown', async () => {
    await runningServer();
    await service.gracefulStop(SERVER_ID);

    await vi.advanceTimersByTimeAsync(STOP_TIMEOUT);

    expect(row()).toMatchObject({ status: 'stopped', lastExitReason: 'shutdown_timeout' });
    expect(onServerStopped.mock.calls).toEqual([[SERVER_ID]]);
  });

  it('runs when the stop completed while DSM was down', async () => {
    setRow({ status: 'stopping', processPid: 4321, processStartToken: 'gone' });
    await service.reconcile();
    await flush();
    expect(row().status).toBe('stopped');
    expect(onServerStopped.mock.calls).toEqual([[SERVER_ID]]);
  });

  it('does not run after a crash', async () => {
    const pid = await runningServer();
    processes.exit(pid, { code: 1, signal: null });
    await flush();
    expect(row().status).toBe('failed');
    expect(onServerStopped).not.toHaveBeenCalled();
  });

  it.each([
    [
      'exit after #shutdown',
      async (pid: number) => {
        processes.exit(pid, { code: 0, signal: null });
      },
    ],
    [
      'watchdog kill',
      async () => {
        await vi.advanceTimersByTimeAsync(STOP_TIMEOUT);
      },
    ],
  ])('a restart (%s) runs it without waiting for it to finish', async (_label, finishStop) => {
    onServerStopped.mockReturnValue(new Promise<void>(() => undefined));
    const pid = await runningServer();
    await service.restart(SERVER_ID);

    await finishStop(pid);
    await flush();

    expect(onServerStopped.mock.calls).toEqual([[SERVER_ID]]);
    expect(processes.spawnCalls).toHaveLength(2);
  });

  it.each([new Error('disk full'), 'disk full'])(
    'a failing hook (%s) is logged and does not fail the stop',
    async failure => {
      onServerStopped.mockRejectedValue(failure);
      await runningServer();

      await expect(service.forceStop(SERVER_ID)).resolves.toMatchObject({ status: 'stopped' });
      await flush();

      expect(logger.warn).toHaveBeenCalledWith(
        { serverId: SERVER_ID, error: 'disk full' },
        'Post-stop hook failed',
      );
    },
  );

  it('stops normally when no hook is configured', async () => {
    service = createService();
    await runningServer();
    await expect(service.forceStop(SERVER_ID)).resolves.toMatchObject({ status: 'stopped' });
  });
});
