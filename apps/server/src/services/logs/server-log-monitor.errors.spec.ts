import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServerLogAlertDto } from '@aegis/api-contracts';

// A real filesystem, except that a test can make one open() fail or run a step first.
const hooks = vi.hoisted(() => ({
  beforeOpen: null as null | (() => Promise<void> | void),
  openError: null as null | Error,
}));
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const step = hooks.beforeOpen;
      hooks.beforeOpen = null;
      await step?.();
      if (hooks.openError) {
        const error = hooks.openError;
        hooks.openError = null;
        throw error;
      }
      return actual.open(...args);
    },
  };
});

import { ServerLogMonitor } from './server-log-monitor';

const COMPILE = 'Can\'t compile "World" script module!';
let dir: string;
let sent: ServerLogAlertDto[];
let errors: unknown[];
let unhandled: unknown[];
let monitor: ServerLogMonitor;
const onUnhandled = (reason: unknown) => unhandled.push(reason);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-monitor-errors-'));
  sent = [];
  errors = [];
  unhandled = [];
  hooks.beforeOpen = null;
  hooks.openError = null;
  process.on('unhandledRejection', onUnhandled);
  monitor = new ServerLogMonitor({
    listActiveServers: () => [{ id: 'srv-1', name: 'Main', profilesDir: dir }],
    broadcast: (_event, data) => sent.push(data),
    onError: error => errors.push(error),
    cooldownMs: 0,
  });
});

afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
  monitor.close();
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('monitor survives failures (AC-5)', () => {
  it('reports a file that vanished between stat and open, and keeps polling', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    await monitor.tick();
    fs.appendFileSync(rpt, `${COMPILE}\n`);
    const failure = Object.assign(new Error('gone'), { code: 'ENOENT' });
    hooks.openError = failure;

    await expect(monitor.tick()).resolves.toBeUndefined();

    expect(errors).toEqual([failure]);
    expect(sent).toEqual([]);

    await monitor.tick();
    expect(sent).toHaveLength(1);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(unhandled).toEqual([]);
  });

  it('does not let a failing kind stop the other kinds of the same poll', async () => {
    fs.writeFileSync(path.join(dir, 'DayZServer_x64_1.RPT'), '');
    fs.writeFileSync(path.join(dir, 'script_1.log'), '');
    await monitor.tick();
    fs.appendFileSync(path.join(dir, 'DayZServer_x64_1.RPT'), `${COMPILE}\n`);
    fs.appendFileSync(path.join(dir, 'script_1.log'), `${COMPILE}\n`);
    hooks.openError = new Error('first open fails');

    await monitor.tick();

    expect(errors).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it('uses the bytes actually read when the file shrinks between stat and read', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, 'start\n');
    await monitor.tick();
    const line = `${COMPILE}\n`;
    fs.appendFileSync(rpt, line);
    // Between stat and read the file is cut back to the first 10 bytes of the new line.
    hooks.beforeOpen = () => fs.truncateSync(rpt, 6 + 10);

    await monitor.tick();
    expect(sent).toEqual([]);

    fs.appendFileSync(rpt, line.slice(10));
    await monitor.tick();

    expect(sent).toHaveLength(1);
    expect(sent[0]?.message).toBe(COMPILE);
  });

  it('hands a failing interval poll to onError', async () => {
    vi.useFakeTimers();
    const failure = new Error('list failed');
    const failing = new ServerLogMonitor({
      listActiveServers: () => {
        throw failure;
      },
      broadcast: () => undefined,
      onError: error => errors.push(error),
      intervalMs: 1_000,
    });

    failing.start();
    await vi.advanceTimersByTimeAsync(1_000);
    failing.close();

    expect(errors).toEqual([failure]);
    expect(unhandled).toEqual([]);
  });

  it('stays quiet when a failing poll has no error handler', async () => {
    vi.useFakeTimers();
    const silent = new ServerLogMonitor({
      listActiveServers: () => {
        throw new Error('boom');
      },
      broadcast: () => undefined,
      intervalMs: 1_000,
    });

    silent.start();
    await vi.advanceTimersByTimeAsync(1_000);
    silent.close();

    expect(unhandled).toEqual([]);
  });
});
