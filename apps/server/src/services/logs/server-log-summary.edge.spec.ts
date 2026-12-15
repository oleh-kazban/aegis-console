import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { summarizeLogFile } from './server-log-summary';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-summary-edge-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeFile = (content: string) => {
  const filePath = path.join(dir, 'x.RPT');
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

describe('summarizeLogFile edge cases (AC-3)', () => {
  it('returns an empty summary for an empty file', async () => {
    const { filePath, fileSize } = writeFile('');

    expect(await summarizeLogFile({ filePath, fileSize })).toEqual({
      errorCount: 0,
      warningCount: 0,
      issues: [],
      diagnostics: [],
      truncated: false,
      scannedBytes: 0,
    });
  });

  it('lists the more frequent group first within the same severity', async () => {
    const { filePath, fileSize } = writeFile(
      [
        '10:00:00 SCRIPT    (E): rare problem',
        '10:00:01 SCRIPT    (E): common problem',
        '10:00:02 SCRIPT    (E): common problem',
        '',
      ].join('\n'),
    );

    const { issues } = await summarizeLogFile({ filePath, fileSize });

    expect(issues.map(i => [i.sample, i.count])).toEqual([
      ['SCRIPT    (E): common problem', 2],
      ['SCRIPT    (E): rare problem', 1],
    ]);
  });

  it('lists the more recent group first when the counts are equal', async () => {
    const { filePath, fileSize } = writeFile(
      ['10:00:00 SCRIPT    (E): old problem', '10:00:01 SCRIPT    (E): new problem', ''].join('\n'),
    );

    const { issues } = await summarizeLogFile({ filePath, fileSize });

    expect(issues.map(i => i.lastLineNumber)).toEqual([2, 1]);
  });

  it('takes the stack frame from an older occurrence when the newest one has none', async () => {
    const { filePath, fileSize } = writeFile(
      [
        '10:00:00 SCRIPT    (E): NULL pointer',
        'scripts/4_world/a.c:10',
        '10:00:01 SCRIPT    (E): NULL pointer',
        '',
      ].join('\n'),
    );

    const { issues } = await summarizeLogFile({ filePath, fileSize });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ count: 2, frame: 'scripts/4_world/a.c:10' });
  });

  it('reads a line that is longer than one chunk', async () => {
    const { filePath, fileSize } = writeFile(
      'ok\n10:00:00 SCRIPT    (E): a very long failing line indeed\nend\n',
    );

    const res = await summarizeLogFile({ filePath, fileSize, chunkBytes: 8 });

    expect(res.errorCount).toBe(1);
    expect(res.issues[0]).toMatchObject({ firstLineNumber: 2, lastLineNumber: 2 });
  });

  it('stops when the file is shorter than the size it was given', async () => {
    const { filePath } = writeFile('10:00:00 SCRIPT    (E): boom\n');

    const res = await summarizeLogFile({ filePath, fileSize: 1000, chunkBytes: 500 });

    expect(res.errorCount).toBe(0);
    expect(res.scannedBytes).toBe(0);
  });
});
