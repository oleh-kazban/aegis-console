import { describe, expect, it } from 'vitest';

import { toWarningTag, warningTagError } from './warning-minutes.utils';

const RANGE = { min: 2, max: 60 };
const NOT_NUMBER = 'Enter a whole number of minutes.';
const OUT_OF_RANGE = 'Enter a number from 2 to 60.';

describe('warning time tags (DSM-00367)', () => {
  it.each([
    [' 5 ', '5'],
    ['05', '5'],
    [' abc ', 'abc'],
    ['   ', ''],
  ])('normalizes %j to %j', (raw, tag) => {
    expect(toWarningTag(raw)).toBe(tag);
  });

  it.each(['2', '60'])('accepts the bound %s', tag => {
    expect(warningTagError(tag, RANGE)).toBe(true);
  });

  it.each(['0', '1', '61'])('rejects %s as out of range', tag => {
    expect(warningTagError(tag, RANGE)).toBe(OUT_OF_RANGE);
  });

  it.each(['abc', '2.5', '-5', '1e1', '5m'])('rejects %j as not a whole number', tag => {
    expect(warningTagError(tag, RANGE)).toBe(NOT_NUMBER);
  });
});
