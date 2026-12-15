import { describe, expect, it } from 'vitest';

import {
  LOG_LINES_EVENT,
  LOG_ROTATED_EVENT,
  LOG_SEARCH_DEFAULT_LIMIT,
  LOG_SEARCH_MAX_QUERY_LENGTH,
  SERVER_LOG_KIND_VALUES,
  serverLogFileQuerySchema,
  serverLogFilesResponseSchema,
  serverLogKindSchema,
  serverLogLinesEventSchema,
  serverLogRotatedEventSchema,
  serverLogSearchQuerySchema,
  serverLogSearchResponseSchema,
  serverLogStreamQuerySchema,
  serverLogTailSchema,
} from './log.contract';

const SAMPLE_FILE = {
  name: 'DayZServer_x64_2026-11-17_10-00-00.RPT',
  size: 42,
  modifiedAt: '2026-11-17T10:00:00.000Z',
};

describe('server log contracts (DSM-00117)', () => {
  it('accepts all four log kinds and rejects unknown values', () => {
    expect(SERVER_LOG_KIND_VALUES).toEqual(['rpt', 'adm', 'script', 'crash']);
    for (const kind of SERVER_LOG_KIND_VALUES) {
      expect(serverLogKindSchema.parse(kind)).toBe(kind);
    }
    expect(serverLogKindSchema.safeParse('unknown').success).toBe(false);
  });

  it('validates the optional file query parameter', () => {
    expect(serverLogFileQuerySchema.parse({})).toEqual({});
    expect(serverLogFileQuerySchema.parse({ file: 'server.RPT' })).toEqual({ file: 'server.RPT' });
    expect(serverLogFileQuerySchema.safeParse({ file: '' }).success).toBe(false);
  });

  it('validates the files listing response', () => {
    const payload = {
      kind: 'rpt',
      files: [SAMPLE_FILE],
      activeFile: SAMPLE_FILE.name,
    };
    expect(serverLogFilesResponseSchema.parse(payload)).toEqual(payload);
    expect(
      serverLogFilesResponseSchema.parse({ kind: 'crash', files: [], activeFile: null }),
    ).toEqual({ kind: 'crash', files: [], activeFile: null });
  });

  it('validates a tail with and without a file', () => {
    const tail = {
      kind: 'rpt',
      file: SAMPLE_FILE,
      lines: ['a', 'b'],
      offset: 42,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 2,
      live: true,
    };
    expect(serverLogTailSchema.parse(tail)).toEqual(tail);
    expect(
      serverLogTailSchema.safeParse({ ...tail, file: null, lines: [], offset: 0, totalLines: 0 })
        .success,
    ).toBe(true);
    expect(serverLogTailSchema.safeParse({ ...tail, offset: -1 }).success).toBe(false);
    expect(serverLogTailSchema.safeParse({ ...tail, firstLineNumber: 0 }).success).toBe(false);
  });

  it('coerces the stream offset from the query string', () => {
    expect(serverLogStreamQuerySchema.parse({ from: '120', file: 'x.RPT' })).toEqual({
      from: 120,
      file: 'x.RPT',
    });
    expect(serverLogStreamQuerySchema.parse({})).toEqual({ from: 0 });
    expect(serverLogStreamQuerySchema.safeParse({ from: '-3' }).success).toBe(false);
    expect(serverLogStreamQuerySchema.safeParse({ from: 'abc' }).success).toBe(false);
  });

  it('validates log.lines and log.rotated SSE events', () => {
    expect(LOG_LINES_EVENT).toBe('log.lines');
    expect(
      serverLogLinesEventSchema.safeParse({ file: 'x.RPT', lines: ['a'], offset: 2 }).success,
    ).toBe(true);

    expect(LOG_ROTATED_EVENT).toBe('log.rotated');
    expect(
      serverLogRotatedEventSchema.parse({
        previousFile: 'old.RPT',
        file: SAMPLE_FILE,
      }),
    ).toEqual({
      previousFile: 'old.RPT',
      file: SAMPLE_FILE,
    });
    expect(
      serverLogRotatedEventSchema.safeParse({ previousFile: null, file: SAMPLE_FILE }).success,
    ).toBe(true);
  });

  it('parses search queries with safe boolean coercion and severity-only filtering', () => {
    expect(serverLogSearchQuerySchema.parse({ q: 'NULL pointer' })).toEqual({
      q: 'NULL pointer',
      mode: 'text',
      caseSensitive: false,
      severity: 'all',
      context: 0,
      limit: LOG_SEARCH_DEFAULT_LIMIT,
    });

    // Query-string "false" must become boolean false (unlike z.coerce.boolean()).
    expect(
      serverLogSearchQuerySchema.parse({
        q: 'error',
        mode: 'regex',
        caseSensitive: 'false',
        context: '2',
        limit: '100',
      }),
    ).toEqual({
      q: 'error',
      mode: 'regex',
      caseSensitive: false,
      severity: 'all',
      context: 2,
      limit: 100,
    });

    expect(serverLogSearchQuerySchema.parse({ q: 'x', caseSensitive: 'true' }).caseSensitive).toBe(
      true,
    );
    expect(serverLogSearchQuerySchema.parse({ severity: 'error' })).toMatchObject({
      q: '',
      severity: 'error',
    });

    // Rejects empty query when severity is 'all', excessive query length, and out-of-range context/limit.
    expect(serverLogSearchQuerySchema.safeParse({}).success).toBe(false);
    expect(serverLogSearchQuerySchema.safeParse({ q: '', severity: 'all' }).success).toBe(false);
    expect(
      serverLogSearchQuerySchema.safeParse({ q: 'a'.repeat(LOG_SEARCH_MAX_QUERY_LENGTH + 1) })
        .success,
    ).toBe(false);
    expect(serverLogSearchQuerySchema.safeParse({ q: 'x', context: '3' }).success).toBe(false);
    expect(serverLogSearchQuerySchema.safeParse({ q: 'x', limit: '501' }).success).toBe(false);
  });

  it('validates the search response payload', () => {
    const response = {
      kind: 'script',
      file: SAMPLE_FILE,
      matches: [
        { lineNumber: 41, line: '12:00:00 info', severity: null, isMatch: false },
        { lineNumber: 42, line: 'SCRIPT    (E): boom', severity: 'error', isMatch: true },
      ],
      matchCount: 1,
      truncated: false,
      scannedBytes: 4096,
    };
    expect(serverLogSearchResponseSchema.parse(response)).toEqual(response);
  });
});
