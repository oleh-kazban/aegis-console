import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { searchLogFile } from './server-log-search';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-sev-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const write = (content: string) => {
  const filePath = path.join(dir, 'script_1.log');
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

const base = { query: '', mode: 'text', caseSensitive: false } as const;

describe('severity filter across chunk boundaries (AC-2)', () => {
  const lines = [
    '10:00:00 SCRIPT    (I): boot',
    '10:00:01 SCRIPT    (E): NULL pointer',
    "Class:      'PlayerBase'",
    'Stack trace:',
    'scripts/4_world/a.c:10',
    'scripts/4_world/b.c:20',
    '10:00:02 SCRIPT    (I): done',
  ];

  it.each([8, 16, 24, 40, 64])(
    'keeps every stack frame with its parent error (chunk of %i bytes)',
    async chunkBytes => {
      const { filePath, fileSize } = write(`${lines.join('\n')}\n`);

      const res = await searchLogFile({
        ...base,
        filePath,
        fileSize,
        severity: 'error',
        chunkBytes,
      });

      expect(res.matches.map(m => m.lineNumber)).toEqual([2, 3, 4, 5, 6]);
      expect(res.matches.every(m => m.severity === 'error')).toBe(true);
    },
  );

  it('does not hand a frame block to the next entry when it is read in small chunks', async () => {
    const { filePath, fileSize } = write(`${lines.join('\n')}\n`);

    const res = await searchLogFile({
      ...base,
      filePath,
      fileSize,
      severity: 'warning',
      chunkBytes: 16,
    });

    expect(res.matches).toEqual([]);
  });

  it('stops holding a frame block back once it exceeds 1 MiB and still returns', async () => {
    const frames = Array.from({ length: 45_000 }, (_, i) => `scripts/4_world/f${i}.c:1`);
    const text = `10:00:01 SCRIPT    (E): boom\n${frames.join('\n')}\n10:00:02 SCRIPT    (I): done\n`;
    expect(Buffer.byteLength(text)).toBeGreaterThan(1024 * 1024);
    const { filePath, fileSize } = write(text);

    const res = await searchLogFile({
      ...base,
      filePath,
      fileSize,
      severity: 'error',
      chunkBytes: 64 * 1024,
      limit: 500,
    });

    expect(res.matchCount).toBeGreaterThan(0);
    expect(res.matches.every(m => m.severity === 'error' || m.severity === null)).toBe(true);
  });
});
