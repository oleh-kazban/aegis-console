import { eq } from 'drizzle-orm';
import { mkdir, mkdtemp, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_LAUNCH_OPTIONS } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, type Server, servers } from '@aegis/database';
import { ProcessSpawnError } from '@aegis/platform';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { ServerAutoStartService } from './server-auto-start.service';
import { LifecycleError, ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW = 1_800_000_000_000;
const DELAY = 10_000;
const READY = 1_000;
const MINUTE = 60_000;
const TERMINATION = '12:00:00.000 --- Termination successfully completed ---';

let dbInstance: DatabaseInstance;
let processes: FakeProcessManager;
let lifecycle: ServerLifecycleService;
let autoStart: ServerAutoStartService;
let dir: string;
let ready: boolean;
let refusal: string | null;
let beforeStart: () => void;
const audit = vi.fn();
const broadcast = vi.fn();
const portAnswers = vi.fn<(port: number) => Promise<boolean>>();
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

const row = () =>
  dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get() as Server;
const setRow = (values: Partial<Server>) =>
  dbInstance.db.update(servers).set(values).where(eq(servers.id, SERVER_ID)).run();
const actions = () => audit.mock.calls.map(([, action]) => action);
const spawns = () => processes.spawnCalls.length;
const pid = () => row().processPid as number;

/** The services of one Aegis process over the shared database. */
function boot() {
  lifecycle = new ServerLifecycleService(
    {
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      processes,
      locks: { assertNoActiveEditLock: vi.fn() },
      assertFilesFree: () => {
        beforeStart();
        if (refusal) throw new LifecycleError(refusal as never, 'refused');
      },
    },
    {
      readyPollMs: READY,
      readinessProbe: async () => ready,
      pollIntervalMs: 500,
      logger,
      onUnexpectedExit: id => autoStart.handleCrash(id),
    },
  );
  autoStart = new ServerAutoStartService({
    db: dbInstance.db,
    lifecycle,
    portAnswers,
    clock: Date.now,
    logger,
    broadcast,
    audit,
  });
}

async function shutDownAegis() {
  autoStart.close();
  await lifecycle.close();
}

/** Restarts Aegis and runs the startup sequence. */
async function restartAegis() {
  await shutDownAegis();
  boot();
  autoStart.boot(await lifecycle.reconcile());
  await vi.advanceTimersByTimeAsync(0);
}

const waitStatus = (status: Server['status']) =>
  vi.waitFor(() => expect(row().status).toBe(status));

async function running() {
  await lifecycle.start(SERVER_ID);
  await vi.advanceTimersByTimeAsync(READY);
  await waitStatus('running');
}

async function crash() {
  processes.exit(pid());
  await waitStatus('failed');
}

/** Waits out the delay and lets the automatically started server answer. */
async function restarted(expectedSpawns: number) {
  await vi.advanceTimersByTimeAsync(DELAY);
  await vi.waitFor(() => expect(spawns()).toBe(expectedSpawns));
  await vi.advanceTimersByTimeAsync(READY);
  await waitStatus('running');
}

const longAfter = () => vi.advanceTimersByTimeAsync(10 * MINUTE);

/** The RPT of the tracked run, last written at `modified`. */
async function writeRpt(lines: string, { port = 2302, modified = new Date() } = {}) {
  const file = path.join(dir, 'profiles', `DayZServer_x64_${port}.RPT`);
  await writeFile(file, `== DayZServer -config=serverDZ.cfg -port=${port}\n${lines}\n`);
  await utimes(file, modified, modified);
}

/** A tracked process that ended while Aegis was down. */
function seedGone(values: Partial<Server> = {}) {
  setRow({
    status: 'running',
    processPid: 4242,
    processStartToken: 'token-4242',
    processStartedAt: new Date(5_000),
    ...values,
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    now: NOW,
  });
  ready = true;
  refusal = null;
  beforeStart = () => undefined;
  portAnswers.mockResolvedValue(false);
  dir = await mkdtemp(path.join(tmpdir(), 'aegis-auto-'));
  await mkdir(path.join(dir, 'profiles'));
  dbInstance = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  dbInstance.db
    .insert(servers)
    .values({
      id: SERVER_ID,
      name: 'Chernarus',
      installPath: dir,
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      gamePort: 2302,
      queryPort: 27016,
      autoRestart: true,
      launchOptions: DEFAULT_LAUNCH_OPTIONS,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  processes = new FakeProcessManager();
  boot();
});

afterEach(async () => {
  await shutDownAegis();
  dbInstance.close();
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

describe('exit reason (DSM-00421)', () => {
  beforeEach(() => setRow({ autoRestart: false }));

  it.each([
    ['ends the log', TERMINATION],
    ['ends a CRLF log', `12:00:00.000 hello\r\n${TERMINATION}\r`],
    ['follows more than 64 KiB of log', `${'x'.repeat(200 * 1024)}\n${TERMINATION}`],
  ])('reads "stopped outside" when the termination line %s', async (_case, lines) => {
    await running();
    await writeRpt(lines);

    await crash();

    expect(row().lastExitReason).toBe('stopped_outside');
  });

  it.each<[string, () => Promise<void>]>([
    ['there is no log', async () => undefined],
    ['the line is not the last one', () => writeRpt(`${TERMINATION}\n12:00:01.000 more`)],
    [
      'chat quotes the line',
      () => writeRpt('12:00:00.000 Chat("Bob"): --- Termination successfully completed ---'),
    ],
    ['the log is older than the run', () => writeRpt(TERMINATION, { modified: new Date(1_000) })],
    ['the log belongs to another port', () => writeRpt(TERMINATION, { port: 2402 })],
    [
      'the profiles folder cannot be used',
      async () => {
        setRow({ profilePath: '../outside' });
      },
    ],
  ])('reads "crashed" when %s', async (_case, arrange) => {
    await running();
    await arrange();

    await crash();

    expect(row().lastExitReason).toBe('crashed');
  });

  it('does not follow a symlinked run log and reads "crashed"', async context => {
    await running();
    await writeRpt(TERMINATION);
    const log = path.join(dir, 'profiles', 'DayZServer_x64_2302.RPT');
    const target = path.join(dir, 'elsewhere.RPT');
    await rename(log, target);
    try {
      await symlink(target, log, 'file');
    } catch {
      context.skip('symlinks cannot be created on this host');
    }

    await crash();

    expect(row().lastExitReason).toBe('crashed');
  });

  it('reads "stopped outside" for a clean exit found when Aegis starts', async () => {
    seedGone();
    await writeRpt(TERMINATION);

    await restartAegis();

    expect(row()).toMatchObject({ status: 'failed', lastExitReason: 'stopped_outside' });
  });

  it('keeps a force stop that happens while the log is being read', async () => {
    await running();
    await writeRpt(TERMINATION);
    const exiting = pid();

    processes.exit(exiting);
    await Promise.resolve();
    setRow({ status: 'stopped', processPid: null, lastExitReason: 'force_stopped' });
    await lifecycle.close();

    expect(row()).toMatchObject({ status: 'stopped', lastExitReason: 'force_stopped' });
  });
});

describe('restart after a crash (DSM-00418)', () => {
  it('starts the server again after 10 s and audits the crash and the restart', async () => {
    await running();
    await crash();

    await vi.advanceTimersByTimeAsync(DELAY - 1_000);
    expect(spawns()).toBe(1);
    await restarted(2);

    expect(actions()).toEqual(['serverCrash', 'serverAutoRestart']);
    expect(portAnswers).toHaveBeenCalledWith(27016);
  });

  it('starts nothing while the switch is off', async () => {
    setRow({ autoRestart: false });
    await running();
    await crash();

    await longAfter();

    expect(spawns()).toBe(1);
    expect(row()).toMatchObject({ status: 'failed', autoStartProblem: null });
    expect(audit).not.toHaveBeenCalled();
  });

  it('does not restart a server that was shut down outside Aegis', async () => {
    await running();
    await writeRpt(TERMINATION);
    await crash();

    await longAfter();

    expect(spawns()).toBe(1);
    expect(audit).not.toHaveBeenCalled();
  });

  it('does not restart a force-stopped server', async () => {
    await running();
    await lifecycle.forceStop(SERVER_ID);

    await longAfter();

    expect(spawns()).toBe(1);
    expect(audit).not.toHaveBeenCalled();
  });

  it('does not restart a server whose graceful stop completed', async () => {
    await running();
    setRow({ status: 'stopping' });
    processes.exit(pid(), { code: 0, signal: null });
    await waitStatus('stopped');

    await longAfter();

    expect(spawns()).toBe(1);
  });

  it('does not restart a crash while a delayed stop is pending', async () => {
    await running();
    setRow({ pendingStopAt: new Date(NOW + MINUTE), pendingStopRequestedAt: new Date(NOW) });
    await crash();

    await longAfter();

    expect(spawns()).toBe(1);
    expect(audit).not.toHaveBeenCalled();
  });

  it('keeps the pending stop when it is cleared while the log is being read', async () => {
    await running();
    setRow({ pendingStopAt: new Date(NOW + MINUTE), pendingStopRequestedAt: new Date(NOW) });

    processes.exit(pid());
    await Promise.resolve();
    setRow({ pendingStopAt: null, pendingStopRequestedAt: null });
    // Still running: the exit is not applied yet, so the change landed during the read.
    expect(row().status).toBe('running');
    await waitStatus('failed');
    await longAfter();

    expect(spawns()).toBe(1);
    expect(audit).not.toHaveBeenCalled();
    expect(row().autoRestartDueAt).toBeNull();
  });

  it('restarts a crash while a delayed restart is pending', async () => {
    await running();
    setRow({
      pendingStopAt: new Date(NOW + MINUTE),
      pendingStopRequestedAt: new Date(NOW),
      restartRequested: true,
    });
    await crash();

    await restarted(2);
  });

  it('counts an automatic restart that exits while starting as a crash', async () => {
    await running();
    await crash();
    ready = false;
    await vi.advanceTimersByTimeAsync(DELAY);
    await vi.waitFor(() => expect(spawns()).toBe(2));

    await crash();
    expect(row().lastExitReason).toBe('start_failed');
    await vi.advanceTimersByTimeAsync(DELAY);

    await vi.waitFor(() => expect(spawns()).toBe(3));
    expect(row().autoRestartTimes).toHaveLength(2);
  });

  it('retries a spawn error of an automatic start until the limit', async () => {
    await running();
    await crash();
    processes.spawnError = new ProcessSpawnError('SPAWN_FAILED', 'nope');

    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(DELAY);

    expect(spawns()).toBe(4);
    expect(row().autoStartProblem?.reason).toBe('gave_up');
    expect(actions()).not.toContain('serverAutoRestart');
    expect(audit.mock.calls.filter(([, action]) => action === 'serverAutoStartFailed')).toEqual(
      Array(3).fill([SERVER_ID, 'serverAutoStartFailed', 'start_failed']),
    );
    expect(broadcast).toHaveBeenCalledExactlyOnceWith('server.autostart.failed', {
      serverId: SERVER_ID,
      reason: 'gave_up',
    });
  });

  it('does not retry a manual start that exits while starting', async () => {
    ready = false;
    await lifecycle.start(SERVER_ID);
    await crash();

    await longAfter();

    expect(spawns()).toBe(1);
    expect(audit).not.toHaveBeenCalled();
  });

  it('does not retry a manual start that cannot spawn', async () => {
    processes.spawnError = new ProcessSpawnError('SPAWN_FAILED', 'nope');
    await expect(lifecycle.start(SERVER_ID)).rejects.toThrow();

    await longAfter();

    expect(spawns()).toBe(1);
  });
});

describe('crash-loop limit (DSM-00418)', () => {
  const recent = [NOW - 9 * MINUTE, NOW - 5 * MINUTE, NOW - MINUTE];

  it('gives up on the fourth crash within 10 minutes and says so', async () => {
    await running();
    for (let n = 2; n <= 4; n++) {
      await crash();
      await restarted(n);
    }

    await crash();
    await longAfter();

    expect(spawns()).toBe(4);
    expect(row()).toMatchObject({ status: 'failed', autoStartProblem: { reason: 'gave_up' } });
    expect(audit).toHaveBeenLastCalledWith(SERVER_ID, 'serverAutoRestartGaveUp', 'gave_up');
    expect(broadcast).toHaveBeenCalledExactlyOnceWith('server.autostart.failed', {
      serverId: SERVER_ID,
      reason: 'gave_up',
    });
  });

  it('keeps gave up over an Aegis restart and clears it at the next start', async () => {
    await running();
    setRow({ autoRestartTimes: recent });
    await crash();

    await restartAegis();
    expect(row().autoStartProblem?.reason).toBe('gave_up');
    await lifecycle.start(SERVER_ID);

    expect(row()).toMatchObject({ autoStartProblem: null, autoRestartTimes: [] });
  });

  it('counts restarts made before Aegis restarted', async () => {
    await running();
    setRow({ autoRestartTimes: recent });
    await shutDownAegis();
    boot();
    await lifecycle.reconcile();

    await crash();

    expect(row().autoStartProblem?.reason).toBe('gave_up');
  });

  it('does not count restarts older than 10 minutes', async () => {
    await running();
    setRow({ autoRestartTimes: [NOW - 10 * MINUTE - READY, NOW - 5 * MINUTE, NOW - MINUTE] });
    await crash();

    await restarted(2);

    expect(row().autoRestartTimes).toHaveLength(3);
  });

  it('keeps the count over a scheduled restart', async () => {
    setRow({ autoRestartTimes: recent });

    await lifecycle.start(SERVER_ID, 'restart');

    expect(row().autoRestartTimes).toEqual(recent);
  });
});

describe('cancelling a waiting restart (DSM-00418)', () => {
  beforeEach(async () => {
    await running();
    await crash();
    await vi.advanceTimersByTimeAsync(DELAY / 2);
  });

  it('starts nothing after the switch is turned off', async () => {
    setRow({ autoRestart: false, autoRestartDueAt: null });

    await longAfter();

    expect(spawns()).toBe(1);
  });

  it('starts once when a user starts the server during the delay', async () => {
    await lifecycle.start(SERVER_ID);
    await longAfter();

    expect(spawns()).toBe(2);
    expect(actions()).toEqual(['serverCrash']);
  });

  it('starts nothing after the server is deleted', async () => {
    dbInstance.db.delete(servers).run();

    await longAfter();

    expect(spawns()).toBe(1);
  });

  it('starts nothing once Aegis began shutting down', async () => {
    lifecycle.beginClose();

    await longAfter();

    expect(spawns()).toBe(1);
    expect(row().autoStartProblem).toBeNull();
  });

  it('carries the restart out on the next Aegis start', async () => {
    await shutDownAegis();
    boot();
    autoStart.boot(await lifecycle.reconcile());

    await vi.advanceTimersByTimeAsync(DELAY / 2);

    await vi.waitFor(() => expect(spawns()).toBe(2));
  });
});

describe('a refused automatic start (DSM-00418)', () => {
  it.each([
    ['SERVER_BACKUP_IN_PROGRESS', 'backup'],
    ['SERVER_RESTORE_IN_PROGRESS', 'restore'],
    ['SERVER_WIPE_IN_PROGRESS', 'wipe'],
    ['SERVER_SWAP_INCOMPLETE', 'unfinished_file_change'],
    ['SERVER_STEAMCMD_TASK_RUNNING', 'steamcmd_task'],
    ['SERVER_CONFIG_EDIT_IN_PROGRESS', 'config_edit'],
    ['SERVER_LAUNCH_NOT_READY', 'launch_not_ready'],
    ['SOMETHING_ELSE', 'other'],
  ])('reports %s as "%s" once, without counting it', async (code, reason) => {
    await running();
    await crash();
    refusal = code;

    await longAfter();

    expect(spawns()).toBe(1);
    expect(row()).toMatchObject({
      autoStartProblem: { reason },
      autoRestartTimes: [],
      autoRestartDueAt: null,
    });
    expect(audit).toHaveBeenLastCalledWith(SERVER_ID, 'serverAutoStartFailed', reason);
    expect(broadcast).toHaveBeenCalledExactlyOnceWith('server.autostart.failed', {
      serverId: SERVER_ID,
      reason,
    });
  });

  it('does not start a server whose query port already answers', async () => {
    await running();
    await crash();
    portAnswers.mockResolvedValue(true);

    await longAfter();

    expect(spawns()).toBe(1);
    expect(row()).toMatchObject({
      autoStartProblem: { reason: 'port_in_use' },
      autoRestartTimes: [],
    });
  });

  it('starts nothing when Aegis begins shutting down during the port check', async () => {
    await running();
    await crash();
    portAnswers.mockImplementation(async () => {
      lifecycle.beginClose();
      return false;
    });

    await longAfter();

    expect(spawns()).toBe(1);
  });
});

describe('offline exit (DSM-00418)', () => {
  it('restarts a server that ended while Aegis was down', async () => {
    seedGone();

    await restartAegis();
    await vi.advanceTimersByTimeAsync(DELAY);

    await vi.waitFor(() => expect(spawns()).toBe(1));
    expect(row().autoRestartTimes).toHaveLength(1);
    expect(actions()).toEqual(['serverCrash', 'serverAutoRestart']);
  });

  it.each<[string, Partial<Server>, string]>([
    ['it shut down cleanly', {}, TERMINATION],
    ['a stop was in progress', { status: 'stopping' }, ''],
    ['a delayed stop was pending', { pendingStopAt: new Date(NOW) }, ''],
    ['a manual start had not finished', { status: 'starting' }, ''],
  ])('does not restart it when %s', async (_case, values, log) => {
    seedGone(values);
    if (log) await writeRpt(log);

    await restartAegis();
    await longAfter();

    expect(spawns()).toBe(0);
  });
});

describe('start when Aegis starts (DSM-00417)', () => {
  beforeEach(() => setRow({ autoRestart: false, startWithAegis: true }));

  it.each<[string, Partial<Server>]>([
    ['stopped', { status: 'stopped' }],
    ['failed', { status: 'failed' }],
    [
      'given up',
      {
        status: 'failed',
        autoStartProblem: { reason: 'gave_up', at: new Date(NOW).toISOString() },
        autoRestartTimes: [NOW, NOW, NOW],
      },
    ],
  ])('starts a %s server once, as a system action, with a fresh count', async (_case, values) => {
    setRow(values);

    await restartAegis();

    await vi.waitFor(() => expect(actions()).toEqual(['serverAutoStart']));
    expect(spawns()).toBe(1);
    expect(row()).toMatchObject({ autoRestartTimes: [], autoStartProblem: null });
  });

  it('starts nothing when no server is switched on', async () => {
    setRow({ startWithAegis: false });

    await restartAegis();
    await longAfter();

    expect(spawns()).toBe(0);
    expect(portAnswers).not.toHaveBeenCalled();
  });

  it.each(['running', 'starting', 'stopping'] as const)(
    'does not start an adopted %s server again',
    async status => {
      processes.alive.set(4242, 'token-4242');
      seedGone({ status, autoRestart: true });

      await restartAegis();
      await longAfter();

      expect(spawns()).toBe(0);
    },
  );

  it('does not start a server that is completing a scheduled restart twice', async () => {
    setRow({ autoRestart: true, restartRequested: true });

    await restartAegis();
    await longAfter();

    expect(spawns()).toBe(1);
    expect(actions()).not.toContain('serverAutoStart');
  });

  it('starts once when both switches are on and a crash restart is due', async () => {
    setRow({ autoRestart: true, status: 'failed', autoRestartDueAt: new Date(NOW + DELAY) });

    await restartAegis();
    await longAfter();

    expect(spawns()).toBe(1);
    expect(actions()).toEqual(['serverAutoStart']);
  });

  it('refuses when the query port already answers', async () => {
    portAnswers.mockResolvedValue(true);

    await restartAegis();

    await vi.waitFor(() => expect(row().autoStartProblem?.reason).toBe('port_in_use'));
    expect(spawns()).toBe(0);
    expect(actions()).toEqual(['serverAutoStartFailed']);
  });

  it('refuses when the tracked process could not be checked', async () => {
    seedGone();
    processes.isAliveError = new Error('no access');
    processes.isPidRunning = () => {
      throw new Error('no access');
    };

    await restartAegis();

    expect(spawns()).toBe(0);
    expect(row()).toMatchObject({
      autoStartProblem: { reason: 'state_unknown' },
      autoRestartTimes: [],
    });
    expect(audit).toHaveBeenCalledWith(SERVER_ID, 'serverAutoStartFailed', 'state_unknown');
  });

  it('retries a failed boot start like a crash when auto-restart is on', async () => {
    setRow({ autoRestart: true });
    ready = false;
    await restartAegis();
    await vi.waitFor(() => expect(spawns()).toBe(1));

    await crash();
    await vi.advanceTimersByTimeAsync(DELAY);

    await vi.waitFor(() => expect(spawns()).toBe(2));
  });
});

describe('a failed automatic start with auto-restart off (DSM-00417)', () => {
  beforeEach(() => setRow({ autoRestart: false, startWithAegis: true }));

  async function expectReported() {
    await longAfter();

    expect(spawns()).toBe(1);
    expect(row()).toMatchObject({ status: 'failed', autoStartProblem: { reason: 'start_failed' } });
    expect(audit.mock.calls.filter(([, action]) => action === 'serverAutoStartFailed')).toEqual([
      [SERVER_ID, 'serverAutoStartFailed', 'start_failed'],
    ]);
    expect(broadcast).toHaveBeenCalledExactlyOnceWith('server.autostart.failed', {
      serverId: SERVER_ID,
      reason: 'start_failed',
    });
  }

  it('reports a spawn error, and never as a started server', async () => {
    processes.spawnError = new ProcessSpawnError('SPAWN_FAILED', 'nope');

    await restartAegis();

    await expectReported();
    expect(actions()).toEqual(['serverAutoStartFailed']);
  });

  it('reports an exit while starting', async () => {
    ready = false;
    await restartAegis();
    await vi.waitFor(() => expect(spawns()).toBe(1));

    await crash();

    await expectReported();
  });

  it.each<[string, () => Promise<void>]>([
    [
      'cannot spawn',
      async () => {
        processes.spawnError = new ProcessSpawnError('SPAWN_FAILED', 'nope');
        await expect(lifecycle.start(SERVER_ID)).rejects.toThrow();
      },
    ],
    [
      'exits while starting',
      async () => {
        ready = false;
        await lifecycle.start(SERVER_ID);
        await crash();
      },
    ],
  ])('reports nothing for a manual start that %s', async (_case, fail) => {
    await fail();
    await longAfter();

    expect(row().autoStartProblem).toBeNull();
    expect(audit).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
  });
});

describe('races around an automatic start (DSM-00418)', () => {
  async function waitingRestart() {
    await running();
    await crash();
  }

  it('waits on when the stored due time is later than the timer', async () => {
    await waitingRestart();
    setRow({ autoRestartDueAt: new Date(Date.now() + 2 * DELAY) });

    await vi.advanceTimersByTimeAsync(DELAY);
    expect(spawns()).toBe(1);

    await restarted(2);
  });

  it('stores the restart, without a timer, for a crash while Aegis is closing', async () => {
    await running();
    lifecycle.beginClose();
    await crash();

    await longAfter();

    expect(spawns()).toBe(1);
    expect(row().autoRestartDueAt).toBeInstanceOf(Date);
  });

  it('reports nothing when a start fails because Aegis is closing', async () => {
    await waitingRestart();
    beforeStart = () => lifecycle.beginClose();

    await longAfter();

    expect(row().autoStartProblem).toBeNull();
    expect(actions()).toEqual(['serverCrash']);
  });

  it('reports nothing when someone else started the server meanwhile', async () => {
    await waitingRestart();
    beforeStart = () => {
      setRow({ status: 'running' });
    };

    await longAfter();

    expect(row().autoStartProblem).toBeNull();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('keeps the stored exit when crash handling throws', async () => {
    await running();
    vi.spyOn(autoStart, 'handleCrash').mockImplementation(() => {
      throw new Error('boom');
    });

    await crash();

    await vi.waitFor(() => expect(logger.error).toHaveBeenCalled());
    expect(row().lastExitReason).toBe('crashed');
  });

  it('keeps a status that changed while the log of an offline exit was read', async () => {
    seedGone();
    await writeRpt(TERMINATION);

    const reconciled = lifecycle.reconcile();
    for (let i = 0; i < 3; i++) await Promise.resolve();
    setRow({ status: 'stopped' });
    await reconciled;

    expect(row()).toMatchObject({ status: 'stopped', lastExitReason: null });
  });
});
