import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { endSteamCmdProcesses, startSteamCmd } from './steamcmd-signin';

// `process.kill` is a fake in every test: no real process group is signalled.

const mockSpawn = vi.fn();

vi.mock('./steamcmd-console', async () => ({
  spawnInConsole: (await import('node:child_process')).spawn,
}));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, spawn: (...args: unknown[]) => mockSpawn(...args) };
});

const originalPlatform = process.platform;
const setPlatform = (value: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { value });

/** Process groups that still have a member. */
const alive = new Set<number>();
/** Signals that a group does not survive. */
let fatal = new Map<number, NodeJS.Signals[]>();
let signals: [number, NodeJS.Signals][] = [];
let children: EventEmitter[] = [];

function start(pid: number, dies: NodeJS.Signals[] = ['SIGTERM', 'SIGKILL']) {
  const child = Object.assign(new EventEmitter(), { pid });
  mockSpawn.mockReturnValueOnce(child);
  alive.add(pid);
  fatal.set(pid, dies);
  children.push(child);
  startSteamCmd('steamcmd', ['+quit']);
  return child;
}

/** Whether the promise is done, after `ms` of fake time. */
function watch(promise: Promise<void>) {
  const state = { done: false };
  void promise.then(() => (state.done = true));
  return async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    return state.done;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  setPlatform('linux');
  alive.clear();
  fatal = new Map();
  signals = [];
  children = [];
  vi.spyOn(process, 'kill').mockImplementation((target, signal) => {
    const pid = -target;
    if (!alive.has(pid)) throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
    if (typeof signal === 'string') {
      signals.push([target, signal]);
      if (fatal.get(pid)?.includes(signal)) alive.delete(pid);
    }
    return true;
  });
});

afterEach(() => {
  // Forgets the fake pids.
  for (const child of children) child.emit('close', 0);
  setPlatform(originalPlatform);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('endSteamCmdProcesses (AC-10)', () => {
  it('sends SIGTERM to every running group and returns once they are gone', async () => {
    start(101);
    start(102);

    const done = watch(endSteamCmdProcesses());

    expect(await done(100)).toBe(true);
    expect(signals).toEqual([
      [-101, 'SIGTERM'],
      [-102, 'SIGTERM'],
    ]);
  });

  it('does not return while a group is still running', async () => {
    start(101, []);

    const done = watch(endSteamCmdProcesses());

    expect(await done(3_000)).toBe(false);
    alive.delete(101);
    expect(await done(100)).toBe(true);
    expect(signals).toEqual([[-101, 'SIGTERM']]);
  });

  it('kills a group that ignores SIGTERM for 5 s, and only that one', async () => {
    start(101);
    start(102, ['SIGKILL']);

    const done = watch(endSteamCmdProcesses());

    await done(4_900);
    expect(signals).not.toContainEqual([-102, 'SIGKILL']);
    expect(await done(300)).toBe(true);
    expect(signals).toContainEqual([-102, 'SIGKILL']);
    expect(signals).not.toContainEqual([-101, 'SIGKILL']);
    expect(alive.size).toBe(0);
  });

  it('gives up 2 s after SIGKILL, inside the 30 s stop timeout', async () => {
    start(101, []);

    const done = watch(endSteamCmdProcesses());

    expect(await done(6_800)).toBe(false);
    expect(await done(400)).toBe(true);
    expect(signals).toEqual([
      [-101, 'SIGTERM'],
      [-101, 'SIGKILL'],
    ]);
  });

  it('leaves a process that already closed alone, as its pid may be reused', async () => {
    start(101).emit('close', 0);

    await endSteamCmdProcesses();

    expect(process.kill).not.toHaveBeenCalled();
  });

  it('returns at once for a group that is already gone', async () => {
    start(101);
    alive.delete(101);

    const done = watch(endSteamCmdProcesses());

    expect(await done(0)).toBe(true);
    expect(signals).toEqual([]);
  });

  it('never signals group 0, which is the group of Aegis itself', async () => {
    start(0);

    await endSteamCmdProcesses();

    expect(process.kill).not.toHaveBeenCalled();
  });

  it('does nothing on Windows', async () => {
    setPlatform('win32');
    start(101);

    await endSteamCmdProcesses();

    expect(process.kill).not.toHaveBeenCalled();
  });
});
