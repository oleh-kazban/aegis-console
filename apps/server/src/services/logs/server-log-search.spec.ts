import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InvalidSearchRegexError, searchLogFile } from './server-log-search';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-search-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeFile = (name: string, content: string) => {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

describe('searchLogFile (DSM-00117)', () => {
  it('matches literal text case-insensitively and case-sensitively with exact line numbers', async () => {
    const { filePath, fileSize } = writeFile(
      'server.RPT',
      '\uFEFF10:00:00 Boot\r\n10:00:01 Player Alice joined\r\n10:00:02 player alice killed\r\n',
    );

    const insensitive = await searchLogFile({
      filePath,
      fileSize,
      query: 'ALICE',
      mode: 'text',
      caseSensitive: false,
      severity: 'all',
    });
    expect(insensitive.matchCount).toBe(2);
    expect(insensitive.truncated).toBe(false);
    expect(insensitive.matches).toEqual([
      { lineNumber: 2, line: '10:00:01 Player Alice joined', severity: null, isMatch: true },
      { lineNumber: 3, line: '10:00:02 player alice killed', severity: null, isMatch: true },
    ]);

    const sensitive = await searchLogFile({
      filePath,
      fileSize,
      query: 'Alice',
      mode: 'text',
      caseSensitive: true,
      severity: 'all',
    });
    expect(sensitive.matchCount).toBe(1);
    expect(sensitive.matches[0]).toMatchObject({ lineNumber: 2, isMatch: true });
  });

  it('supports regex mode and throws InvalidSearchRegexError for malformed patterns', async () => {
    const { filePath, fileSize } = writeFile(
      'server.RPT',
      '10:00:00 id=123\n10:00:01 id=abc\n10:00:02 id=999\n',
    );

    const res = await searchLogFile({
      filePath,
      fileSize,
      query: 'id=\\d{3}',
      mode: 'regex',
      caseSensitive: false,
      severity: 'all',
    });
    expect(res.matches.map(m => m.lineNumber)).toEqual([1, 3]);

    await expect(
      searchLogFile({
        filePath,
        fileSize,
        query: '[unclosed',
        mode: 'regex',
        caseSensitive: false,
        severity: 'all',
      }),
    ).rejects.toThrow(InvalidSearchRegexError);
  });

  it('scans backwards in chunks, returns the newest matches chronologically with exact line numbers, and truncates early', async () => {
    const lines = Array.from(
      { length: 100 },
      (_, i) => `10:00:${String(i).padStart(2, '0')} HIT line ${i + 1}`,
    );
    const { filePath, fileSize } = writeFile('big.RPT', `${lines.join('\n')}\n`);

    const res = await searchLogFile({
      filePath,
      fileSize,
      query: 'HIT',
      mode: 'text',
      caseSensitive: true,
      severity: 'all',
      limit: 5,
      chunkBytes: 128,
    });

    expect(res.truncated).toBe(true);
    expect(res.matchCount).toBe(5);
    expect(res.scannedBytes).toBeLessThan(fileSize);
    expect(res.matches.map(m => m.lineNumber)).toEqual([96, 97, 98, 99, 100]);
    expect(res.matches.map(m => m.line)).toEqual([
      '10:00:95 HIT line 96',
      '10:00:96 HIT line 97',
      '10:00:97 HIT line 98',
      '10:00:98 HIT line 99',
      '10:00:99 HIT line 100',
    ]);
  });

  it('includes ±2 context across chunk boundaries and deduplicates overlapping windows', async () => {
    const lines = [
      'line 1',
      'line 2',
      'line 3 MATCH',
      'line 4',
      'line 5 MATCH',
      'line 6',
      'line 7',
      'line 8',
      'line 9',
      'line 10',
    ];
    const { filePath, fileSize } = writeFile('ctx.RPT', `${lines.join('\n')}\n`);

    const res = await searchLogFile({
      filePath,
      fileSize,
      query: 'MATCH',
      mode: 'text',
      caseSensitive: true,
      severity: 'all',
      context: 2,
      chunkBytes: 24,
    });

    expect(res.matchCount).toBe(2);
    expect(res.matches).toEqual([
      { lineNumber: 1, line: 'line 1', severity: null, isMatch: false },
      { lineNumber: 2, line: 'line 2', severity: null, isMatch: false },
      { lineNumber: 3, line: 'line 3 MATCH', severity: null, isMatch: true },
      { lineNumber: 4, line: 'line 4', severity: null, isMatch: false },
      { lineNumber: 5, line: 'line 5 MATCH', severity: null, isMatch: true },
      { lineNumber: 6, line: 'line 6', severity: null, isMatch: false },
      { lineNumber: 7, line: 'line 7', severity: null, isMatch: false },
    ]);
  });

  it('filters by severity including Enforce stack-trace continuation lines', async () => {
    const content = [
      '12:00:00.000 SCRIPT    (I): startup',
      '12:00:01.000 SCRIPT    (E): NULL pointer to instance',
      "Class:      'PlayerBase'",
      'Stack trace:',
      'scripts/4_world/entities/manbase/playerbase.c:1234',
      '12:00:02.000 SCRIPT    (W): minor warning',
      '12:00:03.000 SCRIPT    (I): done',
    ].join('\n');
    const { filePath, fileSize } = writeFile('script_1.log', `${content}\n`);

    const errors = await searchLogFile({
      filePath,
      fileSize,
      query: '',
      mode: 'text',
      caseSensitive: false,
      severity: 'error',
    });

    expect(errors.matchCount).toBe(4);
    expect(errors.matches.map(m => m.lineNumber)).toEqual([2, 3, 4, 5]);
    expect(errors.matches.every(m => m.severity === 'error')).toBe(true);
  });

  it('respects AbortSignal and handles empty files cleanly', async () => {
    const { filePath, fileSize } = writeFile('empty.RPT', '');
    expect(
      await searchLogFile({
        filePath,
        fileSize,
        query: 'x',
        mode: 'text',
        caseSensitive: false,
        severity: 'all',
      }),
    ).toEqual({ matches: [], matchCount: 0, truncated: false, scannedBytes: 0 });

    const nonEmpty = writeFile('some.RPT', 'abc\ndef\n');
    const controller = new AbortController();
    controller.abort();
    const aborted = await searchLogFile({
      filePath: nonEmpty.filePath,
      fileSize: nonEmpty.fileSize,
      query: 'abc',
      mode: 'text',
      caseSensitive: false,
      severity: 'all',
      signal: controller.signal,
    });
    expect(aborted).toEqual({ matches: [], matchCount: 0, truncated: true, scannedBytes: 0 });
  });
});
