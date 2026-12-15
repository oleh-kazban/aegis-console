import { describe, expect, it, vi } from 'vitest';

const created = vi.hoisted(() => [] as { source: string; options: Record<string, unknown> }[]);

vi.mock('node:worker_threads', async () => {
  const { EventEmitter } = await import('node:events');
  class Worker extends EventEmitter {
    constructor(source: string, options: Record<string, unknown>) {
      super();
      created.push({ source, options });
    }
    postMessage() {
      // Not answered: only the way the worker is created is checked.
    }
    terminate() {
      return Promise.resolve(0);
    }
  }
  return { Worker };
});

import { buildLineMatcher } from './server-log-line-matcher';

describe('default regex worker (SR-7)', () => {
  it('is created with memory limits', () => {
    const matcher = buildLineMatcher('a+', 'regex', true);

    void matcher.matchLines(['a'], 1_000);
    matcher.dispose();

    expect(created).toHaveLength(1);
    const limits = created[0]?.options.resourceLimits as Record<string, number>;
    expect(created[0]?.options.eval).toBe(true);
    expect(limits.maxOldGenerationSizeMb).toBeGreaterThan(0);
    expect(limits.maxOldGenerationSizeMb).toBeLessThanOrEqual(256);
    expect(limits.maxYoungGenerationSizeMb).toBeGreaterThan(0);
  });
});
