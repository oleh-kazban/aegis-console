import { describe, expect, it } from 'vitest';

import {
  appendLiveLines,
  appendRotationSeparator,
  createInitialLiveBuffer,
  MAX_LIVE_BUFFER_LINES,
  projectLiveBuffer,
  projectSearchMatches,
} from './logs.helpers';

describe('live buffer (AC-1)', () => {
  it('numbers the initial lines from the first line number', () => {
    const state = createInitialLiveBuffer(['a', 'b'], 10);

    expect(state.entries).toEqual([
      { text: 'a', lineNumber: 10 },
      { text: 'b', lineNumber: 11 },
    ]);
    expect(state.nextLineNumber).toBe(12);
  });

  it('keeps the same state when no line arrives', () => {
    const state = createInitialLiveBuffer(['a'], 1);

    expect(appendLiveLines(state, [])).toBe(state);
  });

  it('appends lines with continuing numbers', () => {
    const state = appendLiveLines(createInitialLiveBuffer(['a'], 1), ['b', 'c']);

    expect(state.entries.map(e => [e.text, e.lineNumber])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
    expect(state.nextLineNumber).toBe(4);
  });

  it('drops the oldest lines beyond the buffer limit', () => {
    const full = createInitialLiveBuffer(
      Array.from({ length: MAX_LIVE_BUFFER_LINES }, (_, i) => `l${i}`),
      1,
    );

    const next = appendLiveLines(full, ['new']);

    expect(next.entries).toHaveLength(MAX_LIVE_BUFFER_LINES);
    expect(next.entries[0]?.text).toBe('l1');
    expect(next.entries.at(-1)).toEqual({ text: 'new', lineNumber: MAX_LIVE_BUFFER_LINES + 1 });
  });

  it('adds a rotation separator and restarts the numbering at 1', () => {
    const state = appendRotationSeparator(createInitialLiveBuffer(['a'], 1), '--- new file ---');

    expect(state.entries.at(-1)).toEqual({
      text: '--- new file ---',
      lineNumber: null,
      separator: true,
    });
    expect(state.nextLineNumber).toBe(1);
  });

  it('keeps the buffer within its limit when a separator is added to a full buffer', () => {
    const full = createInitialLiveBuffer(
      Array.from({ length: MAX_LIVE_BUFFER_LINES }, (_, i) => `l${i}`),
      1,
    );

    const next = appendRotationSeparator(full, 'sep');

    expect(next.entries).toHaveLength(MAX_LIVE_BUFFER_LINES);
    expect(next.entries[0]?.text).toBe('l1');
  });
});

describe('projectLiveBuffer (AC-2)', () => {
  it('lets stack frames inherit the severity of their parent line', () => {
    const state = createInitialLiveBuffer(
      ['10:00:00 SCRIPT    (E): boom', 'Stack trace:', '10:00:01 SCRIPT    (I): fine'],
      1,
    );

    const view = projectLiveBuffer(state.entries);

    expect(view.severities).toEqual(['error', 'error', null]);
    expect(view.lineNumbers).toEqual([1, 2, 3]);
    expect(view.dimmedIndices.size).toBe(0);
  });

  it('marks a separator row and resets severity inheritance after it', () => {
    const state = appendRotationSeparator(
      createInitialLiveBuffer(['10:00:00 SCRIPT    (E): boom'], 1),
      '---',
    );
    const withLine = appendLiveLines(state, ['Stack trace:']);

    const view = projectLiveBuffer(withLine.entries);

    expect([...view.separatorIndices]).toEqual([1]);
    expect(view.severities).toEqual(['error', null, null]);
    expect(view.lineNumbers).toEqual([1, null, 1]);
  });
});

describe('projectSearchMatches (AC-2)', () => {
  const matches = [
    { lineNumber: 2, line: 'ctx', severity: null, isMatch: false },
    { lineNumber: 3, line: 'hit', severity: 'error', isMatch: true },
    { lineNumber: 9, line: 'hit 2', severity: 'error', isMatch: true },
  ] as const;

  it('dims context rows and inserts a gap row when line numbers jump', () => {
    const view = projectSearchMatches(matches, '...', true);

    expect(view.lines).toEqual(['ctx', 'hit', '...', 'hit 2']);
    expect(view.lineNumbers).toEqual([2, 3, null, 9]);
    expect([...view.separatorIndices]).toEqual([2]);
    expect([...view.dimmedIndices]).toEqual([0]);
  });

  it('omits the gap row when gaps are switched off', () => {
    const view = projectSearchMatches(matches, '...', false);

    expect(view.lines).toEqual(['ctx', 'hit', 'hit 2']);
    expect(view.separatorIndices.size).toBe(0);
  });
});
