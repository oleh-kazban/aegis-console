import { describe, expect, it } from 'vitest';

import type { BackgroundTaskItemDto, ModFailureReasonCode } from '@aegis/api-contracts';

import { ModLinkError } from '../server/mod-link.service';

import {
  classifyFinalizeError,
  formatFailureGroups,
  formatFailureSummary,
  ModStepError,
  REASON_TEXT,
  sanitizeReason,
  truncateReason,
} from './mod-failure';

let seq = 0;
function failed(name: string, reasonCode: string, reason: string): BackgroundTaskItemDto {
  seq += 1;
  return {
    modId: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    workshopId: String(1000 + seq),
    name,
    stage: 'failed',
    outcome: 'failed',
    reasonCode,
    reason,
  };
}
const real = (name: string) => failed(name, 'REAL_FOLDER_EXISTS', REASON_TEXT.REAL_FOLDER_EXISTS);
const names = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('formatFailureSummary', () => {
  it('lists 25 identical failures as one line with three names and "and 22 more"', () => {
    const items = names('M', 25).map(real);
    const text = formatFailureSummary({ done: 6, total: 31, pastVerb: 'installed', items });

    expect(text).toBe(
      `6/31 mods installed; 25 failed.\n25 mods: ${REASON_TEXT.REAL_FOLDER_EXISTS} — M0, M1, M2 and 22 more`,
    );
    expect(text).toContain(
      '25 mods: a real folder already exists in the server folder (back up and replace to fix)',
    );
  });

  it.each([
    [1, '1 mod: ', 'A'],
    [2, '2 mods: ', 'A, B'],
    [3, '3 mods: ', 'A, B, C'],
    [4, '4 mods: ', 'A, B, C and 1 more'],
  ])('names %i failed mod(s) of one reason (3-name boundary)', (count, head, listed) => {
    const items = ['A', 'B', 'C', 'D'].slice(0, count).map(real);
    const text = formatFailureGroups(items);
    expect(text).toBe(`${head}${REASON_TEXT.REAL_FOLDER_EXISTS} — ${listed}`);
  });

  it('reports two mods with the same display name separately by counting both', () => {
    const items = [real('Same'), real('Same')];
    expect(formatFailureGroups(items)).toBe(
      `2 mods: ${REASON_TEXT.REAL_FOLDER_EXISTS} — Same, Same`,
    );
  });

  it('orders groups by count descending, then first seen', () => {
    const items = [
      failed('a1', 'LINK_FAILED', 'Linking failed (EPERM)'),
      real('b1'),
      real('b2'),
      failed('c1', 'KEYS_FAILED', 'Key sync failed (EACCES)'),
      failed('a2', 'LINK_FAILED', 'Linking failed (EPERM)'),
      real('b3'),
    ];
    const lines = formatFailureGroups(items).split('\n');

    expect(lines).toEqual([
      `3 mods: ${REASON_TEXT.REAL_FOLDER_EXISTS} — b1, b2, b3`,
      '2 mods: Linking failed (EPERM) — a1, a2',
      '1 mod: Key sync failed (EACCES) — c1',
    ]);
  });

  it('keeps first-seen order for groups with equal counts', () => {
    const items = [
      failed('x', 'KEYS_FAILED', 'Key sync failed (E1)'),
      failed('y', 'LINK_FAILED', 'Linking failed (E2)'),
    ];
    expect(formatFailureGroups(items).split('\n')).toEqual([
      '1 mod: Key sync failed (E1) — x',
      '1 mod: Linking failed (E2) — y',
    ]);
  });

  it('splits variable-reason codes by their text but merges fixed-text codes', () => {
    const items = [
      failed('a', 'LINK_FAILED', 'Linking failed (EPERM)'),
      failed('b', 'LINK_FAILED', 'Linking failed (EBUSY)'),
      failed('c', 'CONTENT_MISSING', 'text one'),
      failed('d', 'CONTENT_MISSING', 'text two'),
    ];
    const lines = formatFailureGroups(items).split('\n');

    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('2 mods: text one — c, d');
  });

  it('shows at most 5 groups, then "and N more reasons"', () => {
    const items = Array.from({ length: 7 }, (_, i) =>
      failed(`m${i}`, 'STEAMCMD_ITEM_ERROR', `reason ${i}`),
    );
    const lines = formatFailureGroups(items).split('\n');

    expect(lines).toHaveLength(6);
    expect(lines[4]).toBe('1 mod: reason 4 — m4');
    expect(lines[5]).toBe('and 2 more reasons');
  });

  it('shows exactly 5 groups without the "more reasons" line', () => {
    const items = Array.from({ length: 5 }, (_, i) =>
      failed(`m${i}`, 'STEAMCMD_ITEM_ERROR', `reason ${i}`),
    );
    expect(formatFailureGroups(items)).not.toContain('more reasons');
  });

  it('ignores items that did not fail and counts only failures in the header', () => {
    const ok: BackgroundTaskItemDto = { ...real('ok'), outcome: 'done', stage: 'done' };
    const text = formatFailureSummary({
      done: 1,
      total: 2,
      pastVerb: 'verified',
      items: [ok, real('bad')],
    });
    expect(text.split('\n')[0]).toBe('1/2 mods verified; 1 failed.');
    expect(text).not.toContain('ok');
  });

  it('groups a failed item with no reason code and no reason under the fixed NO_RESULT text', () => {
    const item: BackgroundTaskItemDto = { ...real('x'), reasonCode: undefined, reason: undefined };
    expect(formatFailureGroups([item])).toBe(`1 mod: ${REASON_TEXT.NO_RESULT} — x`);
  });

  it('merges items with no reason code into the group of items that report NO_RESULT', () => {
    const bare: BackgroundTaskItemDto = { ...real('x'), reasonCode: undefined, reason: undefined };
    const reported = failed('y', 'NO_RESULT', REASON_TEXT.NO_RESULT);
    expect(formatFailureGroups([bare, reported])).toBe(`2 mods: ${REASON_TEXT.NO_RESULT} — x, y`);
  });
});

describe('sanitizeReason', () => {
  it('turns each control character into a space', () => {
    expect(sanitizeReason('a\nb\rc\td\u0000e\u001bf')).toBe('a b c d e f');
  });

  it('trims the result, including control characters at either end', () => {
    expect(sanitizeReason('\n  Timeout \u0000')).toBe('Timeout');
  });

  it('leaves a clean reason unchanged', () => {
    expect(sanitizeReason('Timeout (retry)')).toBe('Timeout (retry)');
  });

  it('caps the reason at 300 characters after the control characters are replaced', () => {
    const cleaned = sanitizeReason('x\n'.repeat(400));
    expect(cleaned).toHaveLength(300);
    expect(cleaned).not.toMatch(/\p{Cc}/u);
    expect(cleaned.endsWith('…')).toBe(true);
  });
});

describe('truncateReason', () => {
  it('keeps a 300 character reason and cuts a longer one to 300 with an ellipsis', () => {
    expect(truncateReason('a'.repeat(300))).toHaveLength(300);
    const cut = truncateReason('a'.repeat(301));
    expect(cut).toHaveLength(300);
    expect(cut.endsWith('…')).toBe(true);
  });
});

describe('classifyFinalizeError', () => {
  const linkError = (code: ModFailureReasonCode, message = 'C:\\secret\\path') =>
    new ModLinkError(409, 'MOD_ALREADY_INSTALLED', message, code);

  it.each(['REAL_FOLDER_EXISTS', 'CONTENT_MISSING', 'META_MISMATCH'] as const)(
    'maps a ModLinkError %s to its fixed text and keeps the message only in detail',
    code => {
      const step = classifyFinalizeError(linkError(code), 'linking');

      expect(step).toBeInstanceOf(ModStepError);
      expect(step).toMatchObject({ stage: 'linking', reasonCode: code, reason: REASON_TEXT[code] });
      expect(step.detail).toBe('C:\\secret\\path');
      expect(step.reason).not.toContain('secret');
    },
  );

  it('maps a ModLinkError LINK_FAILED to a path-free reason', () => {
    const step = classifyFinalizeError(linkError('LINK_FAILED', '/srv/x/@Mod'), 'linking');
    expect(step.reasonCode).toBe('LINK_FAILED');
    expect(step.reason).toBe('Linking failed (invalid folder or install path)');
    expect(step.detail).toBe('/srv/x/@Mod');
  });

  it('classifies a generic linking error as LINK_FAILED with the errno code and the raw message in detail', () => {
    const err = Object.assign(new Error("EPERM: symlink '/abs/path'"), { code: 'EPERM' });
    const step = classifyFinalizeError(err, 'linking');

    expect(step).toMatchObject({
      stage: 'linking',
      reasonCode: 'LINK_FAILED',
      reason: 'Linking failed (EPERM)',
    });
    expect(step.detail).toContain('/abs/path');
    expect(step.reason).not.toContain('/abs/path');
  });

  it('classifies a keys-stage error as KEYS_FAILED, using "unknown" without an errno code', () => {
    const step = classifyFinalizeError(new Error('boom'), 'keys');
    expect(step).toMatchObject({
      stage: 'keys',
      reasonCode: 'KEYS_FAILED',
      reason: 'Key sync failed (unknown)',
      detail: 'boom',
    });
  });

  it('stringifies a thrown non-Error into detail', () => {
    const step = classifyFinalizeError('plain text', 'linking');
    expect(step.detail).toBe('plain text');
    expect(step.reason).toBe('Linking failed (unknown)');
  });

  it('ignores a non-string errno code', () => {
    const step = classifyFinalizeError(Object.assign(new Error('x'), { code: 5 }), 'linking');
    expect(step.reason).toBe('Linking failed (unknown)');
  });

  it('returns an existing ModStepError unchanged', () => {
    const original = new ModStepError('linking', 'MOD_REMOVED', REASON_TEXT.MOD_REMOVED, 'd');
    expect(classifyFinalizeError(original, 'keys')).toBe(original);
  });
});
