import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, type Server, servers } from '@aegis/database';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { FakeRconSessions } from './__fixtures__/fake-rcon-session';
import { ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const START = 1_763_400_000_000;

const stopIn = (minutes: number) =>
  `say -1 The server is going to be stopped in ${minutes} minutes. Please stop and get out of your vehicle.`;
const restartIn = (minutes: number) =>
  `say -1 The server is going to be restarted in ${minutes} minutes. Please stop and get out of your vehicle.`;
const STOP_FINAL = 'say -1 The server is stopping. Log out immediately.';
const RESTART_FINAL = 'say -1 The server is restarting. Log out immediately.';
const STOP_CANCELLED = 'say -1 The server shutdown has been cancelled.';

describe('ServerLifecycleService countdown warnings (DSM-00364)', () => {
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let rcon: FakeRconSessions;
  let logger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let service: ServerLifecycleService;
  let requestedAt: number;
  /** Seconds since the request at which each RCON session logged in. */
  let times: number[];

  const row = (): Server =>
    dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get() as Server;
  const setRow = (values: Partial<Server>) =>
    dbInstance.db.update(servers).set(values).where(eq(servers.id, SERVER_ID)).run();
  const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
  const recordTimes = () => {
    times.push((Date.now() - requestedAt) / 1000);
  };
  /** Every command with the second it was sent at. */
  const sent = () => rcon.commands.map((command, i) => [times[i], command]);

  async function runningServer(): Promise<number> {
    const started = await service.start(SERVER_ID);
    await vi.advanceTimersByTimeAsync(10);
    expect(row().status).toBe('running');
    rcon.commands.length = 0;
    requestedAt = Date.now();
    return started.processPid as number;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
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
    rcon = new FakeRconSessions();
    times = [];
    requestedAt = START;
    rcon.onLogin = recordTimes;
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    service = new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: vi.fn() },
        rcon: rcon.factory,
      },
      { readyPollMs: 10, readinessProbe: async () => true, platform: 'linux', logger },
    );
  });

  afterEach(async () => {
    await service.close();
    dbInstance.close();
    vi.useRealTimers();
  });

  describe('schedule', () => {
    it('warns at the start, at every mark below the delay, then shuts down', async () => {
      await runningServer();

      await service.gracefulStop(SERVER_ID, { delaySec: 3600 });
      await pass(3600);

      expect(sent()).toEqual([
        [0, stopIn(60)],
        [1800, stopIn(30)],
        [2400, stopIn(20)],
        [2700, stopIn(15)],
        [3000, stopIn(10)],
        [3300, stopIn(5)],
        [3360, stopIn(4)],
        [3420, stopIn(3)],
        [3480, stopIn(2)],
        [3540, STOP_FINAL],
        [3600, '#shutdown'],
      ]);
    });

    it('does not repeat the mark equal to the delay, and uses restart texts', async () => {
      await runningServer();

      await service.restart(SERVER_ID, { delaySec: 300 });
      await pass(300);

      expect(sent()).toEqual([
        [0, restartIn(5)],
        [60, restartIn(4)],
        [120, restartIn(3)],
        [180, restartIn(2)],
        [240, RESTART_FINAL],
        [300, '#shutdown'],
      ]);
    });

    it.each([
      [
        61,
        [
          [0, stopIn(2)],
          [1, STOP_FINAL],
          [61, '#shutdown'],
        ],
      ],
      [
        60,
        [
          [0, STOP_FINAL],
          [60, '#shutdown'],
        ],
      ],
      [
        30,
        [
          [0, STOP_FINAL],
          [30, '#shutdown'],
        ],
      ],
    ])('handles a %i second delay around the final warning', async (delaySec, expected) => {
      await runningServer();

      await service.gracefulStop(SERVER_ID, { delaySec });
      await pass(delaySec);

      expect(sent()).toEqual(expected);
    });

    it('replaces only the first message with the custom one', async () => {
      await runningServer();

      await service.gracefulStop(SERVER_ID, { delaySec: 180, message: 'Wipe soon' });
      await pass(180);

      expect(sent()).toEqual([
        [0, 'say -1 Wipe soon'],
        [60, stopIn(2)],
        [120, STOP_FINAL],
        [180, '#shutdown'],
      ]);
    });

    it("sends the countdown and cancel notice in the server's language", async () => {
      await runningServer();
      setRow({ playerMessageLanguage: 'uk-UA' });

      await service.restart(SERVER_ID, { delaySec: 180 });
      await pass(120);
      await service.cancelPendingStop(SERVER_ID);
      await pass(0);

      expect(rcon.commands).toEqual([
        'say -1 Сервер буде перезапущено через 3 хвилини. Зупиніться та вийдіть із транспортного засобу.',
        'say -1 Сервер буде перезапущено через 2 хвилини. Зупиніться та вийдіть із транспортного засобу.',
        'say -1 Сервер перезапускається. Негайно вийдіть із гри.',
        'say -1 Перезапуск сервера скасовано.',
      ]);
    });
  });

  describe("the server's own warning times (DSM-00367)", () => {
    it('warns at the listed minutes shorter than the delay, and at 1 minute', async () => {
      await runningServer();
      setRow({ playerWarningMinutes: [45, 7] });

      await service.gracefulStop(SERVER_ID, { delaySec: 3600 });
      await pass(3600);

      expect(sent()).toEqual([
        [0, stopIn(60)],
        [900, stopIn(45)],
        [3180, stopIn(7)],
        [3540, STOP_FINAL],
        [3600, '#shutdown'],
      ]);
    });

    it('skips listed minutes equal to or longer than the delay', async () => {
      await runningServer();
      setRow({ playerWarningMinutes: [10, 5, 2] });

      await service.restart(SERVER_ID, { delaySec: 300 });
      await pass(300);

      expect(sent()).toEqual([
        [0, restartIn(5)],
        [180, restartIn(2)],
        [240, RESTART_FINAL],
        [300, '#shutdown'],
      ]);
    });

    it('sends only the first message and the 1-minute warning for an empty list', async () => {
      await runningServer();
      setRow({ playerWarningMinutes: [] });

      await service.gracefulStop(SERVER_ID, { delaySec: 300 });
      await pass(300);

      expect(sent()).toEqual([
        [0, stopIn(5)],
        [240, STOP_FINAL],
        [300, '#shutdown'],
      ]);
    });

    it('keeps the list a pending countdown was scheduled with', async () => {
      await runningServer();
      setRow({ playerWarningMinutes: [3] });
      await service.gracefulStop(SERVER_ID, { delaySec: 300 });

      setRow({ playerWarningMinutes: [4, 2] });
      await pass(300);

      expect(sent()).toEqual([
        [0, stopIn(5)],
        [120, stopIn(3)],
        [240, STOP_FINAL],
        [300, '#shutdown'],
      ]);
    });
  });

  describe('end of the countdown', () => {
    it('stops warning after a cancel', async () => {
      await runningServer();
      await service.gracefulStop(SERVER_ID, { delaySec: 300 });

      await service.cancelPendingStop(SERVER_ID);
      await pass(300);

      expect(rcon.commands).toEqual([stopIn(5), STOP_CANCELLED]);
    });

    it('runs only the newer countdown after a pending stop is replaced', async () => {
      await runningServer();
      await service.gracefulStop(SERVER_ID, { delaySec: 300 });
      await service.cancelPendingStop(SERVER_ID);
      await pass(0);
      rcon.commands.length = 0;

      await service.gracefulStop(SERVER_ID, { delaySec: 90 });
      await pass(300);

      expect(rcon.commands).toEqual([stopIn(2), STOP_FINAL, '#shutdown']);
    });

    it('stops warning when a stop without delay replaces the pending one', async () => {
      await runningServer();
      await service.gracefulStop(SERVER_ID, { delaySec: 300 });

      await service.gracefulStop(SERVER_ID, { delaySec: 0 });
      await pass(300);

      expect(rcon.commands).toEqual([stopIn(5), '#shutdown']);
    });

    it.each([
      [
        'a force stop',
        async () => {
          await service.forceStop(SERVER_ID);
        },
      ],
      ['a crash', async (pid: number) => processes.exit(pid, { code: 1, signal: null })],
      ['Aegis shutting down', async () => service.close()],
    ])('stops warning after %s', async (_label, leave) => {
      const pid = await runningServer();
      await service.gracefulStop(SERVER_ID, { delaySec: 300 });

      await leave(pid);
      await pass(300);

      expect(rcon.commands).toEqual([stopIn(5)]);
    });

    it('arms nothing when cancelled while the first message is being sent', async () => {
      await runningServer();
      rcon.onLogin = () => {
        rcon.onLogin = null;
        void service.cancelPendingStop(SERVER_ID);
      };

      await service.gracefulStop(SERVER_ID, { delaySec: 300 });
      await pass(300);

      expect(row().status).toBe('running');
      expect(rcon.commands).toHaveLength(2);
      expect(rcon.commands).toContain(STOP_CANCELLED);
      expect(vi.getTimerCount()).toBe(1); // only the status poll
    });

    it('never sends a countdown message after its cancel notice', async () => {
      await runningServer();
      await service.gracefulStop(SERVER_ID, { delaySec: 300 });
      rcon.commands.length = 0;
      rcon.onLogin = () => {
        rcon.onLogin = null;
        void service.cancelPendingStop(SERVER_ID);
      };

      await pass(60);

      expect(rcon.commands).toEqual([STOP_CANCELLED]);
    });

    it('does not contact the server when the stored stop changed before a mark', async () => {
      await runningServer();
      await service.gracefulStop(SERVER_ID, { delaySec: 300 });
      setRow({ pendingStopAt: new Date(START + 999_000) });
      rcon.targets.length = 0;

      await pass(240);

      expect(rcon.targets).toEqual([]);
    });
  });

  describe('after an Aegis restart', () => {
    it('continues with the marks still ahead only', async () => {
      requestedAt = START;
      setRow({
        status: 'running',
        processPid: 4242,
        processStartToken: 'token-4242',
        processStartedAt: new Date(START - 60_000),
        pendingStopAt: new Date(START + 150_000),
        pendingStopRequestedAt: new Date(START - 750_000),
      });
      processes.alive.set(4242, 'token-4242');

      await service.reconcile();
      await pass(150);

      expect(sent()).toEqual([
        [30, stopIn(2)],
        [90, STOP_FINAL],
        [150, '#shutdown'],
      ]);
    });

    it("resumes with the server's listed minutes (DSM-00367)", async () => {
      setRow({
        status: 'running',
        processPid: 4242,
        processStartToken: 'token-4242',
        processStartedAt: new Date(START - 60_000),
        pendingStopAt: new Date(START + 600_000),
        pendingStopRequestedAt: new Date(START - 300_000),
        playerWarningMinutes: [15, 7],
      });
      processes.alive.set(4242, 'token-4242');

      await service.reconcile();
      await pass(600);

      expect(sent()).toEqual([
        [180, stopIn(7)],
        [540, STOP_FINAL],
        [600, '#shutdown'],
      ]);
    });
  });

  describe('failed messages', () => {
    it.each([
      ['login', () => ({ loginResult: { ok: false, error: 'timeout', message: 'No answer.' } })],
      [
        'command',
        () => ({ commandResult: { ok: false, error: 'timeout', message: 'No acknowledgement.' } }),
      ],
    ] as const)('logs a failed countdown %s and still stops on time', async (_stage, failure) => {
      await runningServer();
      await service.gracefulStop(SERVER_ID, { delaySec: 120 });
      const healthy = { loginResult: rcon.loginResult, commandResult: rcon.commandResult };
      Object.assign(rcon, failure());

      await pass(60);
      expect(logger.warn).toHaveBeenCalledWith(
        { serverId: SERVER_ID, reason: expect.any(String) },
        'In-game announcement failed',
      );
      expect(row().pendingStopAt).toEqual(new Date(requestedAt + 120_000));

      Object.assign(rcon, healthy);
      await pass(60);
      expect([times.at(-1), rcon.commands.at(-1)]).toEqual([120, '#shutdown']);
    });

    it('fails the request and starts no countdown when the first message fails', async () => {
      await runningServer();
      rcon.commandResult = { ok: false, error: 'timeout', message: 'No acknowledgement.' };

      await expect(service.gracefulStop(SERVER_ID, { delaySec: 300 })).rejects.toMatchObject({
        errorCode: 'SERVER_RCON_UNREACHABLE',
      });
      await pass(300);

      expect(rcon.commands).toEqual([stopIn(5)]);
      expect(row().pendingStopAt).toBeNull();
    });
  });
});
