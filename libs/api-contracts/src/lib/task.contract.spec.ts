import { describe, expect, it } from 'vitest';

import {
  backgroundTaskItemSchema,
  backgroundTaskProgressSchema,
  backgroundTaskSchema,
  MAX_TASK_ITEM_REASON_LENGTH,
  MAX_TASK_ITEMS,
} from './task.contract';

const base = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'mod_download',
  serverId: null,
  label: 'Download',
  state: 'succeeded',
  progress: { percent: 100, phase: 'done' },
  message: null,
  errorCode: null,
  startedAt: '2026-12-22T10:00:00.000Z',
  finishedAt: '2026-12-22T10:01:00.000Z',
};

describe('backgroundTaskSchema partial flag', () => {
  it.each([true, false])('accepts partial %s', partial => {
    expect(backgroundTaskSchema.parse({ ...base, partial }).partial).toBe(partial);
  });

  it('accepts a task without partial', () => {
    expect(backgroundTaskSchema.parse(base).partial).toBeUndefined();
  });

  it.each(['true', 1, null])('rejects non-boolean partial %j', partial => {
    expect(backgroundTaskSchema.safeParse({ ...base, partial }).success).toBe(false);
  });
});

const item = {
  modId: '00000000-0000-4000-8000-000000000011',
  workshopId: '1559212036',
  name: 'CF',
  stage: 'queued',
};
const withItems = (items: unknown[]) => ({ ...base, progress: { percent: 0, phase: 'p', items } });

describe('task progress items', () => {
  it('accepts a task without items', () => {
    expect(backgroundTaskSchema.parse(base).progress.items).toBeUndefined();
  });

  it('accepts a failed item with stage, reason code and reason', () => {
    const failed = {
      ...item,
      stage: 'failed',
      outcome: 'failed',
      failedAtStage: 'linking',
      reasonCode: 'FUTURE_CODE',
      reason: 'x',
    };
    expect(backgroundTaskSchema.parse(withItems([failed])).progress.items).toEqual([failed]);
  });

  it('accepts a reason of exactly 300 characters', () => {
    const reason = 'r'.repeat(MAX_TASK_ITEM_REASON_LENGTH);
    expect(backgroundTaskItemSchema.safeParse({ ...item, reason }).success).toBe(true);
  });

  it('rejects a reason of 301 characters', () => {
    const reason = 'r'.repeat(MAX_TASK_ITEM_REASON_LENGTH + 1);
    expect(backgroundTaskItemSchema.safeParse({ ...item, reason }).success).toBe(false);
  });

  it('accepts exactly 500 items and rejects 501', () => {
    const many = (n: number) => Array.from({ length: n }, () => item);
    expect(MAX_TASK_ITEMS).toBe(500);
    expect(backgroundTaskSchema.safeParse(withItems(many(500))).success).toBe(true);
    expect(backgroundTaskSchema.safeParse(withItems(many(501))).success).toBe(false);
  });

  it.each([{ stage: 'bogus' }, { modId: 'not-a-uuid' }, { outcome: 'queued' }])(
    'rejects an item with %j',
    patch => {
      expect(backgroundTaskItemSchema.safeParse({ ...item, ...patch }).success).toBe(false);
    },
  );
});

describe('task progress position and stage start (AC-20, AC-27)', () => {
  it('parses old payloads without currentIndex and stageStartedAt', () => {
    expect(backgroundTaskProgressSchema.parse({ percent: 1, phase: 'p' })).not.toHaveProperty(
      'currentIndex',
    );
    expect(backgroundTaskItemSchema.parse(item)).not.toHaveProperty('stageStartedAt');
  });

  it('accepts a positive integer currentIndex', () => {
    expect(
      backgroundTaskProgressSchema.parse({ percent: 1, phase: 'p', currentIndex: 3 }).currentIndex,
    ).toBe(3);
  });

  it.each([0, -1, 1.5, '2'])('rejects currentIndex %j', currentIndex => {
    expect(
      backgroundTaskProgressSchema.safeParse({ percent: 1, phase: 'p', currentIndex }).success,
    ).toBe(false);
  });

  it('accepts an ISO stageStartedAt', () => {
    const parsed = backgroundTaskItemSchema.parse({
      ...item,
      stage: 'downloading',
      stageStartedAt: '2026-12-23T10:00:00.000Z',
    });
    expect(parsed.stageStartedAt).toBe('2026-12-23T10:00:00.000Z');
  });

  it.each(['yesterday', '2026-12-23', 12345])('rejects stageStartedAt %j', stageStartedAt => {
    expect(backgroundTaskItemSchema.safeParse({ ...item, stageStartedAt }).success).toBe(false);
  });
});
