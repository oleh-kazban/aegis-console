import { describe, expect, it } from 'vitest';

import {
  classifyBanTarget,
  formatBanCommand,
  formatBanLine,
  formatKickCommand,
  parseBansFile,
  planBanAdd,
  removeBanLines,
} from './bans';

const GUID_A = '0123456789abcdef0123456789abcdef';
const GUID_B = 'fedcba9876543210fedcba9876543210';
const NOW = 1_800_000_000;
/** UTF-8 bytes of a Cyrillic word as latin1 text: it holds byte A0-class characters. */
const LATIN1_REASON = Buffer.from('Хитрун Р', 'utf8').toString('latin1');

describe('classifyBanTarget', () => {
  it('lowercases a 32-character GUID', () => {
    expect(classifyBanTarget(`  ${GUID_A.toUpperCase()}  `)).toEqual({
      target: GUID_A,
      targetType: 'guid',
    });
  });

  it('accepts an IPv4 address', () => {
    expect(classifyBanTarget('192.0.2.42')).toEqual({ target: '192.0.2.42', targetType: 'ip' });
  });

  it.each(['not-a-guid', '999.1.1.1', `${GUID_A}f`, GUID_A.slice(1), ''])('rejects %j', raw => {
    expect(classifyBanTarget(raw)).toBeNull();
  });
});

describe('parseBansFile', () => {
  it('reads every valid line, duplicates included, and skips the rest', () => {
    const raw = [
      '// BattlEye bans',
      '',
      `${GUID_A} -1 Cheating / wallhack`,
      `${GUID_B} ${NOW} Combat logging`,
      '203.0.113.5 0',
      'malformed line without expiry',
      `${GUID_A} 99999999999999999999 unsafe number`,
      `${GUID_A}\t${NOW} second line`,
    ].join('\r\n');

    expect(parseBansFile(raw)).toEqual([
      { target: GUID_A, targetType: 'guid', expiresAtSec: null, reason: 'Cheating / wallhack' },
      { target: GUID_B, targetType: 'guid', expiresAtSec: NOW, reason: 'Combat logging' },
      { target: '203.0.113.5', targetType: 'ip', expiresAtSec: null, reason: '' },
      { target: GUID_A, targetType: 'guid', expiresAtSec: NOW, reason: 'second line' },
    ]);
  });

  it.each(['﻿', 'ï»¿'])('ignores a leading byte order mark', bom => {
    expect(parseBansFile(`${bom}${GUID_A} -1 x\n`)).toHaveLength(1);
  });

  it('keeps every byte of a non-ASCII reason read as latin1', () => {
    expect(parseBansFile(`${GUID_A} -1 ${LATIN1_REASON}\n`)[0]?.reason).toBe(LATIN1_REASON);
  });
});

describe('planBanAdd', () => {
  const others = `// header\r\n\r\njunk line\r\n${GUID_B} -1 ${LATIN1_REASON}\r\n`;

  it('keeps every other line byte for byte and uses the line ending of the file', () => {
    expect(planBanAdd(others, GUID_A, NOW)).toEqual({ base: others, eol: '\r\n' });
  });

  it('drops the expired lines of the target only', () => {
    const content = `${GUID_A} ${NOW - 10} old\n${GUID_B} ${NOW - 10} other\n${GUID_A} ${NOW} just now\n`;

    expect(planBanAdd(content, GUID_A, NOW)).toEqual({
      base: `${GUID_B} ${NOW - 10} other\n`,
      eol: '\n',
    });
  });

  it.each([
    ['permanent', '-1'],
    ['not yet expired', String(NOW + 1)],
  ])('refuses while a %s ban of the target exists', (_label, expiry) => {
    const content = `${GUID_A} ${NOW - 10} old\n${GUID_A} ${expiry} active\n`;

    expect(planBanAdd(content, GUID_A, NOW)).toBeNull();
  });

  it('terminates a last line that has no line ending', () => {
    expect(planBanAdd('// note', GUID_A, NOW)).toEqual({ base: '// note\n', eol: '\n' });
  });

  it('plans an empty file', () => {
    expect(planBanAdd('', GUID_A, NOW)).toEqual({ base: '', eol: '\n' });
  });
});

describe('removeBanLines', () => {
  it('removes every line of the target and nothing else', () => {
    const content = `// keep\r\n${GUID_A} -1 a\r\njunk\n${GUID_B} -1 ${LATIN1_REASON}\r\n${GUID_A.toUpperCase()} 5 b`;

    expect(removeBanLines(content, GUID_A)).toEqual({
      content: `// keep\r\njunk\n${GUID_B} -1 ${LATIN1_REASON}\r\n`,
      removed: true,
    });
  });

  it('reports that nothing was removed', () => {
    expect(removeBanLines(`${GUID_B} -1\n`, GUID_A)).toEqual({
      content: `${GUID_B} -1\n`,
      removed: false,
    });
  });
});

describe('formatBanLine', () => {
  const entry = { target: GUID_A, targetType: 'guid', expiresAtSec: null, reason: '' } as const;

  it('writes -1 for a permanent ban and omits an empty reason', () => {
    expect(formatBanLine(entry)).toBe(`${GUID_A} -1`);
  });

  it('writes the expiry and the reason', () => {
    expect(formatBanLine({ ...entry, expiresAtSec: NOW, reason: ' Griefing ' })).toBe(
      `${GUID_A} ${NOW} Griefing`,
    );
  });

  it.each(['two\nlines', 'чіт'])('refuses the new reason %j', reason => {
    expect(() => formatBanLine({ ...entry, reason })).toThrow();
  });
});

describe('RCON moderation command formatters', () => {
  it('formats kick commands with and without a reason', () => {
    expect(formatKickCommand(3, 'AFK in safe zone')).toBe('kick 3 AFK in safe zone');
    expect(formatKickCommand(0, '   ')).toBe('kick 0');
    expect(formatKickCommand(1)).toBe('kick 1');
  });

  it('formats ban commands with and without a reason', () => {
    expect(formatBanCommand(2, 60, 'Glitching')).toBe('ban 2 60 Glitching');
    expect(formatBanCommand(2, 0)).toBe('ban 2 0');
  });

  it('rejects newlines, negative slots and durations', () => {
    expect(() => formatKickCommand(1, 'bad\n#shutdown')).toThrow();
    expect(() => formatBanCommand(-1, 60, 'x')).toThrow();
    expect(() => formatBanCommand(1, -5, 'x')).toThrow();
    expect(() => formatKickCommand(1.5)).toThrow();
  });
});
