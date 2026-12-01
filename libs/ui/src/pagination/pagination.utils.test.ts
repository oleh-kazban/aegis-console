import { describe, expect, it } from 'vitest';

import { getPaginationItems } from './pagination.utils';

describe('getPaginationItems', () => {
  it('returns no items for zero or negative total pages', () => {
    expect(getPaginationItems(1, 0)).toEqual([]);
    expect(getPaginationItems(1, -1)).toEqual([]);
  });

  it('returns a single page for one page', () => {
    expect(getPaginationItems(1, 1)).toEqual([1]);
  });

  it('lists every page up to the threshold of siblingCount * 2 + 5', () => {
    expect(getPaginationItems(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(getPaginationItems(1, 9, 2)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('adds a right ellipsis at the start when the list exceeds the threshold', () => {
    expect(getPaginationItems(1, 8)).toEqual([1, 2, 3, 4, 5, 'ellipsis-right', 8]);
  });

  it('adds a left ellipsis at the end', () => {
    expect(getPaginationItems(10, 10)).toEqual([1, 'ellipsis-left', 6, 7, 8, 9, 10]);
  });

  it('adds both ellipses in the middle and keeps the siblings around the page', () => {
    expect(getPaginationItems(10, 20)).toEqual([
      1,
      'ellipsis-left',
      9,
      10,
      11,
      'ellipsis-right',
      20,
    ]);
    expect(getPaginationItems(10, 20, 2)).toEqual([
      1,
      'ellipsis-left',
      8,
      9,
      10,
      11,
      12,
      'ellipsis-right',
      20,
    ]);
  });

  it('works with siblingCount 0', () => {
    expect(getPaginationItems(5, 10, 0)).toEqual([1, 'ellipsis-left', 5, 'ellipsis-right', 10]);
  });
});
