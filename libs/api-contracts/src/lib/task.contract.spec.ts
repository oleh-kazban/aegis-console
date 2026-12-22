import { describe, expect, it } from 'vitest';

import { backgroundTaskSchema } from './task.contract';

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
