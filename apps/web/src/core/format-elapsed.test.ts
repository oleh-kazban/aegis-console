import { describe, expect, it } from 'vitest';

import type { BackgroundTaskItemDto, ModTaskStage } from '@aegis/api-contracts';

import { findCurrentItem, formatElapsed, formatStageWithTime } from './format-elapsed';

const item = (stage: ModTaskStage, extra: Partial<BackgroundTaskItemDto> = {}) => ({
  modId: `00000000-0000-4000-8000-${String(stage.length).padStart(12, '0')}`,
  workshopId: '1',
  name: `Mod ${stage}`,
  stage,
  ...extra,
});

describe('formatElapsed', () => {
  it.each([
    [0, '0s'],
    [999, '0s'],
    [1000, '1s'],
    [45_000, '45s'],
    [59_999, '59s'],
    [60_000, '1m 0s'],
    [80_000, '1m 20s'],
    [3_599_000, '59m 59s'],
    [3_600_000, '1h 0m'],
    [3_720_000, '1h 2m'],
    [7_325_000, '2h 2m'],
  ])('formats %d ms as %s', (ms, expected) => {
    expect(formatElapsed(ms)).toBe(expected);
  });

  it.each([-1, -5000, -3_600_000])('clamps a negative duration (%d ms, clock skew) at 0s', ms => {
    expect(formatElapsed(ms)).toBe('0s');
  });
});

describe('findCurrentItem', () => {
  it('is undefined without items', () => {
    expect(findCurrentItem(undefined)).toBeUndefined();
    expect(findCurrentItem([])).toBeUndefined();
  });

  it.each(['queued', 'done', 'failed'] as const)('ignores a %s item', stage => {
    expect(findCurrentItem([item(stage)])).toBeUndefined();
  });

  it.each(['downloading', 'linking', 'keys'] as const)('finds an item in the %s stage', stage => {
    const current = item(stage);
    expect(findCurrentItem([item('done'), current, item('queued')])).toBe(current);
  });

  it('returns the first active item', () => {
    const first = item('linking');
    expect(findCurrentItem([item('queued'), first, item('downloading')])).toBe(first);
  });
});

describe('formatStageWithTime', () => {
  const started = Date.parse('2026-12-23T10:00:00.000Z');

  it('appends the elapsed time to the stage label', () => {
    const current = item('downloading', { stageStartedAt: '2026-12-23T10:00:00.000Z' });
    expect(formatStageWithTime(current, started + 80_000)).toBe('Downloading, 1m 20s');
  });

  it.each([
    ['linking', 'Linking, 4s'],
    ['keys', 'Copying keys, 4s'],
  ] as const)('labels the %s stage', (stage, expected) => {
    const current = item(stage, { stageStartedAt: '2026-12-23T10:00:00.000Z' });
    expect(formatStageWithTime(current, started + 4000)).toBe(expected);
  });

  it('shows 0s when the stage start is after the clock (skew)', () => {
    const current = item('downloading', { stageStartedAt: '2026-12-23T10:00:30.000Z' });
    expect(formatStageWithTime(current, started)).toBe('Downloading, 0s');
  });

  it('shows the bare stage label without a start time', () => {
    expect(formatStageWithTime(item('downloading'), started)).toBe('Downloading');
  });

  it('shows the bare stage label for an unparsable start time', () => {
    const current = item('downloading', { stageStartedAt: 'not-a-date' });
    expect(formatStageWithTime(current, started)).toBe('Downloading');
  });
});
