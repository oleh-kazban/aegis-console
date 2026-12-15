import { describe, expect, it } from 'vitest';

import { detectLogSeverity, isLogContinuationLine, resolveEffectiveSeverity } from './log-severity';

describe('log-severity', () => {
  describe('detectLogSeverity', () => {
    it.each([
      ['ERROR: cannot load', 'error'],
      ['12:03:11.123 | ERROR | x', 'error'],
      ['12:03:11 Error: x', 'error'],
      ['WARNING: x', 'warning'],
      ['12:00:00 Warning: y', 'warning'],
      ['SCRIPT    (E): NULL pointer to instance', 'error'],
      ['12:00:00.123 SCRIPT    (W): deprecated call', 'warning'],
      ['Unhandled Exception at 0x0000', 'error'],
      ['Server crashed unexpectedly', 'error'],
      ['Fatal error initializing world', 'error'],
      ['player Error joined', null],
      ['plain info line', null],
    ] as const)('%s -> %s', (line, expected) => {
      expect(detectLogSeverity(line)).toBe(expected);
    });
  });

  describe('isLogContinuationLine', () => {
    it.each([
      ['  Function: OnUpdate', true],
      ['\tscripts/4_world/entities/playerbase.c:42', true],
      ["Class:      'PlayerBase'", true],
      ['Entity id:12345', true],
      ["Function: 'OnUpdate'", true],
      ['Stack trace:', true],
      ['scripts/4_world/entities/manbase/playerbase.c:1234', true],
      ['', false],
      ['12:03:11.123 | INFO | Player connected', false],
      ['  12:03:11 Next timestamped entry', false],
      ['SCRIPT    (I): normal script info', false],
      ['Regular unindented message', false],
    ] as const)('%s -> %s', (line, expected) => {
      expect(isLogContinuationLine(line)).toBe(expected);
    });
  });

  describe('resolveEffectiveSeverity', () => {
    it('inherits parent error severity across Enforce stack-trace lines and resets on next entry', () => {
      const lines = [
        '12:00:00.100 SCRIPT    (E): NULL pointer to instance',
        "Class:      'PlayerBase'",
        'Entity id:12345',
        "Function: 'OnUpdate'",
        'Stack trace:',
        'scripts/4_world/entities/manbase/playerbase.c:1234',
        '  at PlayerBase.OnUpdate',
        '12:00:00.200 SCRIPT    (I): recovered',
      ];

      let prev: 'error' | 'warning' | null = null;
      const resolved = lines.map(line => {
        prev = resolveEffectiveSeverity(line, prev);
        return prev;
      });

      expect(resolved).toEqual([
        'error',
        'error',
        'error',
        'error',
        'error',
        'error',
        'error',
        null,
      ]);
    });

    it('does not promote a standalone continuation line when previous severity is null', () => {
      expect(resolveEffectiveSeverity('  indented note', null)).toBeNull();
    });
  });
});
