import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildLineMatcher, InvalidSearchRegexError } from './server-log-line-matcher';

class FakeWorker extends EventEmitter {
  readonly posted: unknown[] = [];
  terminated = 0;
  postMessage(message: unknown) {
    this.posted.push(message);
  }
  terminate() {
    this.terminated += 1;
    return Promise.resolve(0);
  }
}

const asWorker = (fake: FakeWorker) => fake as unknown as Worker;

afterEach(() => {
  vi.useRealTimers();
});

describe('regex line matcher with an injected worker (AC-2)', () => {
  it('rejects with the worker error, drops the worker and cancels the time limit', async () => {
    vi.useFakeTimers();
    const first = new FakeWorker();
    const second = new FakeWorker();
    const workers = [first, second];
    const matcher = buildLineMatcher('a+', 'regex', true, () =>
      asWorker(workers.shift() as FakeWorker),
    );
    const failure = new Error('worker crashed');

    const pending = matcher.matchLines(['a'], 5_000);
    first.emit('error', failure);

    await expect(pending).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
    // The failed worker is dropped: the next batch gets a fresh one.
    const next = matcher.matchLines(['a'], 5_000);
    second.emit('message', [true]);
    await expect(next).resolves.toEqual([true]);
    expect(second.posted).toEqual([{ pattern: 'a+', flags: '', lines: ['a'] }]);
    matcher.dispose();
    expect(second.terminated).toBe(1);
  });

  it('returns null and terminates the worker when the time limit passes', async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const matcher = buildLineMatcher('a+', 'regex', false, () => asWorker(worker));

    const pending = matcher.matchLines(['a'], 100);
    await vi.advanceTimersByTimeAsync(100);

    await expect(pending).resolves.toBeNull();
    expect(worker.terminated).toBe(1);
    expect(worker.listenerCount('message')).toBe(0);
  });

  it('uses the case-insensitive flag unless the search is case sensitive', async () => {
    const worker = new FakeWorker();
    const matcher = buildLineMatcher('a+', 'regex', false, () => asWorker(worker));

    const pending = matcher.matchLines(['A'], 1_000);
    worker.emit('message', [true]);
    await pending;

    expect(worker.posted).toEqual([{ pattern: 'a+', flags: 'i', lines: ['A'] }]);
    matcher.dispose();
  });

  it('does not start a worker for a bad pattern', () => {
    const factory = vi.fn();

    expect(() => buildLineMatcher('[x', 'regex', true, factory)).toThrow(InvalidSearchRegexError);
    expect(factory).not.toHaveBeenCalled();
  });

  it('does not start a worker for literal modes or an empty query', async () => {
    const factory = vi.fn();

    const all = buildLineMatcher('', 'text', false, factory);
    const text = buildLineMatcher('ab', 'text', true, factory);

    expect(await all.matchLines(['x'], 1)).toEqual([true]);
    expect(await text.matchLines(['ab', 'AB'], 1)).toEqual([true, false]);
    expect(factory).not.toHaveBeenCalled();
  });
});
