import { describe, expect, it } from 'vitest';

import { DiagnosticSink } from './diagnostics';

describe('DiagnosticSink', () => {
  const text = 'ab\ncd\n\nef';

  it.each([
    [0, 1, 1],
    [1, 1, 2],
    [2, 1, 3],
    [3, 2, 1],
    [6, 3, 1],
    [7, 4, 1],
    [9, 4, 3],
    [40, 4, 34],
  ])('maps offset %i to line %i, column %i', (offset, line, column) => {
    expect(new DiagnosticSink(text).position(offset)).toEqual({ line, column });
  });

  it('reports a range as start and end positions, with an end before the start clamped', () => {
    const sink = new DiagnosticSink(text);
    sink.error('DUPLICATE_SETTING', 'dup', { start: 3, end: 5 });
    sink.warning('DUPLICATE_SETTING', 'late', { start: 7, end: 1 });
    expect(sink.diagnostics).toEqual([
      expect.objectContaining({ severity: 'error', line: 2, column: 1, endLine: 2, endColumn: 3 }),
      expect.objectContaining({
        severity: 'warning',
        line: 4,
        column: 1,
        endLine: 4,
        endColumn: 1,
      }),
    ]);
  });
});
