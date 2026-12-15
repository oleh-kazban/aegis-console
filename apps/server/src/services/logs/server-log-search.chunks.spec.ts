import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { searchLogFile } from './server-log-search';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-search-chunks-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeFile = (content: string) => {
  const filePath = path.join(dir, 'x.RPT');
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

const base = { mode: 'text', caseSensitive: true, severity: 'all' } as const;

describe('searchLogFile chunk edge cases (AC-2)', () => {
  it('finds a line that is longer than one chunk with its exact line number', async () => {
    const { filePath, fileSize } = writeFile(
      'first\nthis line is much longer than a chunk NEEDLE\nlast\n',
    );

    const res = await searchLogFile({
      ...base,
      filePath,
      fileSize,
      query: 'NEEDLE',
      chunkBytes: 8,
    });

    expect(res.matches).toEqual([
      {
        lineNumber: 2,
        line: 'this line is much longer than a chunk NEEDLE',
        severity: null,
        isMatch: true,
      },
    ]);
  });

  it('returns no matches for a file that holds only a newline', async () => {
    const { filePath, fileSize } = writeFile('\n');

    const res = await searchLogFile({ ...base, filePath, fileSize, query: 'x' });

    expect(res.matches).toEqual([]);
    expect(res.matchCount).toBe(0);
  });

  it('keeps the before-context of the last match even when the limit is reached', async () => {
    const { filePath, fileSize } = writeFile('HIT\na2\na3\na4\nHIT\n');

    const res = await searchLogFile({
      ...base,
      filePath,
      fileSize,
      query: 'HIT',
      context: 2,
      limit: 1,
      chunkBytes: 3,
    });

    expect(res.matchCount).toBe(1);
    expect(res.truncated).toBe(true);
    expect(res.matches.map(m => [m.lineNumber, m.isMatch])).toEqual([
      [3, false],
      [4, false],
      [5, true],
    ]);
  });

  it('stops without matches when the file is shorter than the size it was given', async () => {
    const { filePath } = writeFile('abc\n');

    const res = await searchLogFile({
      ...base,
      filePath,
      fileSize: 100,
      query: 'abc',
      chunkBytes: 50,
    });

    expect(res).toEqual({ matches: [], matchCount: 0, truncated: false, scannedBytes: 0 });
  });
});
