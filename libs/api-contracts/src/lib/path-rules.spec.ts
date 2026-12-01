import { describe, expect, it } from 'vitest';

import { findPathViolation, hasInvalidColon, hasTraversalSegment } from './path-rules';

describe('hasTraversalSegment', () => {
  it.each([
    '..',
    '../a',
    'a/..',
    'a/../b',
    'C:\\a\\..\\b',
    '..\\b',
    'a\\..',
    'a//../b',
    '...',
    'a/.../b',
    'a/.. /b',
    'a\\.. \\b',
  ])('finds a ".." segment in %s', value => expect(hasTraversalSegment(value)).toBe(true));

  it.each(['my..mods', 'C:\\dayz\\my..mods', '/opt/a..b/c', '..a', 'a..', 'a/./b'])(
    'accepts ".." inside a segment name: %s',
    value => expect(hasTraversalSegment(value)).toBe(false),
  );
});

describe('findPathViolation', () => {
  it('returns null for a clean path', () => {
    expect(findPathViolation('C:\\DayZ\\my..mods')).toBeNull();
    expect(findPathViolation('/opt/dayz')).toBeNull();
    expect(findPathViolation('a'.repeat(512))).toBeNull();
  });

  it.each([
    ['', 'LENGTH'],
    ['a'.repeat(513), 'LENGTH'],
    ['a\0b', 'NULL_BYTE'],
    ['a/../b', 'TRAVERSAL'],
    ['a<b', 'INVALID_CHARS'],
    ['a|b', 'INVALID_CHARS'],
    ['a\nb', 'INVALID_CHARS'],
    ['a\tb', 'INVALID_CHARS'],
  ])('reports %j as %s', (value, expected) => {
    expect(findPathViolation(value)).toBe(expected);
  });

  it('reports the null byte before the control character rule', () => {
    expect(findPathViolation('a\0/..')).toBe('NULL_BYTE');
  });
});

describe('hasInvalidColon', () => {
  it.each(['C:\\a', 'c:/a', 'C:', '/opt/dayz', 'plain'])('accepts %s', value =>
    expect(hasInvalidColon(value)).toBe(false),
  );

  it.each(['C:\\a:b', '/opt/a:b', '1:\\a', 'CC:\\a', 'a:b:c'])('refuses %s', value =>
    expect(hasInvalidColon(value)).toBe(true),
  );
});
