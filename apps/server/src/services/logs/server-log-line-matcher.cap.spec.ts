import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildLineMatcher, type LineMatcher } from './server-log-line-matcher';
import { searchLogFile } from './server-log-search';

class FakeWorker extends EventEmitter {
  terminated = 0;
  postMessage() {
    // Never answers, so the worker stays alive until it is released.
  }
  terminate() {
    this.terminated += 1;
    return Promise.resolve(0);
  }
}

const factory = () => new FakeWorker() as unknown as Worker;
let held: LineMatcher[];
let dir: string;

/** Starts a matcher whose worker never answers: it holds one of the worker slots. */
const hold = (timeoutMs = 60_000) => {
  const matcher = buildLineMatcher('a+', 'regex', true, factory);
  held.push(matcher);
  const pending = matcher.matchLines(['a'], timeoutMs);
  return { matcher, pending };
};

beforeEach(() => {
  held = [];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-matcher-cap-'));
});

afterEach(() => {
  vi.useRealTimers();
  for (const matcher of held) matcher.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('regex worker cap (SR-7)', () => {
  it('lets four searches hold a worker and gives the fifth no worker', async () => {
    for (let i = 0; i < 4; i += 1) hold();
    const created = vi.fn(factory);
    const fifth = buildLineMatcher('a+', 'regex', true, created);
    held.push(fifth);

    expect(await fifth.matchLines(['a'], 1_000)).toBeNull();
    expect(created).not.toHaveBeenCalled();
  });

  it('frees a slot on dispose', () => {
    const first = hold();
    for (let i = 0; i < 3; i += 1) hold();
    first.matcher.dispose();

    const created = vi.fn(factory);
    const next = buildLineMatcher('a+', 'regex', true, created);
    held.push(next);
    void next.matchLines(['a'], 60_000);

    expect(created).toHaveBeenCalledTimes(1);
  });

  it('frees a slot when the time limit passes', async () => {
    vi.useFakeTimers();
    const slow = hold(50);
    for (let i = 0; i < 3; i += 1) hold();
    await vi.advanceTimersByTimeAsync(50);
    expect(await slow.pending).toBeNull();

    const created = vi.fn(factory);
    const next = buildLineMatcher('a+', 'regex', true, created);
    held.push(next);
    void next.matchLines(['a'], 60_000);

    expect(created).toHaveBeenCalledTimes(1);
  });

  it('frees a slot when the worker fails', async () => {
    const crashing = new FakeWorker();
    const matcher = buildLineMatcher('a+', 'regex', true, () => crashing as unknown as Worker);
    held.push(matcher);
    const failed = matcher.matchLines(['a'], 1_000);
    crashing.emit('error', new Error('crashed'));
    await expect(failed).rejects.toThrow('crashed');
    for (let i = 0; i < 3; i += 1) hold();

    const created = vi.fn(factory);
    const next = buildLineMatcher('a+', 'regex', true, created);
    held.push(next);
    void next.matchLines(['a'], 60_000);

    expect(created).toHaveBeenCalledTimes(1);
  });

  it('returns a truncated search result when the cap is reached', async () => {
    for (let i = 0; i < 4; i += 1) hold();
    const filePath = path.join(dir, 'x.RPT');
    fs.writeFileSync(filePath, 'aaa\nbbb\n');

    const res = await searchLogFile({
      filePath,
      fileSize: fs.statSync(filePath).size,
      query: 'a+',
      mode: 'regex',
      caseSensitive: true,
      severity: 'all',
    });

    expect(res.truncated).toBe(true);
    expect(res.matches).toEqual([]);
  });
});
