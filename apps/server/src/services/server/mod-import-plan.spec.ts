import { describe, expect, it } from 'vitest';

import { resolveUniqueBatchFolder } from './mod-import-plan';

describe('resolveUniqueBatchFolder', () => {
  it.each(['', '   '])(
    'returns an empty folder for a blank request (%j) and records nothing',
    blank => {
      const taken = new Set<string>();

      expect(resolveUniqueBatchFolder(blank, '300', taken)).toBe('');
      expect(taken.size).toBe(0);
    },
  );

  it('returns a free folder trimmed and marks it taken, ignoring case', () => {
    const taken = new Set<string>();

    expect(resolveUniqueBatchFolder('  @CF  ', '100', taken)).toBe('@CF');
    expect(taken.has('@cf')).toBe(true);
  });

  it('disambiguates a taken folder with the workshop id and marks that taken too', () => {
    const taken = new Set(['@cf']);

    expect(resolveUniqueBatchFolder('@CF', '300', taken)).toBe('@CF_300');
    expect(taken.has('@cf_300')).toBe(true);
  });

  it('cuts a long taken folder to 100 characters before the workshop id', () => {
    const long = `@${'a'.repeat(150)}`;
    const taken = new Set([long.toLowerCase()]);

    expect(resolveUniqueBatchFolder(long, '300', taken)).toBe(`${long.slice(0, 100)}_300`);
  });
});
