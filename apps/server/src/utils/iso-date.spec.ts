import { describe, expect, it } from 'vitest';

import { toIso, toIsoOrNull, toSafeIso } from './iso-date';

const INSTANT = new Date('2026-11-01T12:00:00.000Z');

describe('toIso', () => {
  it('formats a date as an ISO string', () => {
    expect(toIso(INSTANT)).toBe('2026-11-01T12:00:00.000Z');
  });

  it('keeps the milliseconds', () => {
    expect(toIso(new Date('2026-11-01T12:00:00.123Z'))).toBe('2026-11-01T12:00:00.123Z');
  });
});

describe('toIsoOrNull', () => {
  it('formats a date as an ISO string', () => {
    expect(toIsoOrNull(INSTANT)).toBe('2026-11-01T12:00:00.000Z');
  });

  it('returns null for null', () => {
    expect(toIsoOrNull(null)).toBeNull();
  });

  it('formats the epoch instead of treating it as empty', () => {
    expect(toIsoOrNull(new Date(0))).toBe('1970-01-01T00:00:00.000Z');
  });
});

describe('toSafeIso', () => {
  it('formats a normal date like toIso', () => {
    expect(toSafeIso(INSTANT)).toBe('2026-11-01T12:00:00.000Z');
  });

  it('formats the last year before the guard as stored', () => {
    const edge = new Date('9999-12-31T23:59:59.000Z');

    expect(toSafeIso(edge)).toBe('9999-12-31T23:59:59.000Z');
  });

  it('reads a milliseconds value that was parsed as seconds as the same instant', () => {
    const asSeconds = new Date(INSTANT.getTime() * 1000);

    expect(asSeconds.getFullYear()).toBeGreaterThan(9999);
    expect(toSafeIso(asSeconds)).toBe('2026-11-01T12:00:00.000Z');
  });
});
