import { describe, expect, it } from 'vitest';

import { formatUptime } from './format-uptime';

describe('formatUptime', () => {
  it.each([
    [0, '0s'],
    [45, '45s'],
    [59, '59s'],
    [60, '1m'],
    [125, '2m 5s'],
    [3599, '59m 59s'],
    [3600, '1h'],
    [8040, '2h 14m'],
    [86399, '23h 59m'],
    [86400, '1d'],
    [90000, '1d 1h'],
  ])('formats %d seconds as %s', (seconds, expected) => {
    expect(formatUptime(seconds)).toBe(expected);
  });

  it('floors fractions of a second', () => {
    expect(formatUptime(45.9)).toBe('45s');
    expect(formatUptime(125.99)).toBe('2m 5s');
  });

  it.each([-1, Number.NaN])('returns a dash for %s', value => {
    expect(formatUptime(value)).toBe('—');
  });
});
