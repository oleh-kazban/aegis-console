import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InvalidSearchRegexError, searchLogFile } from './server-log-search';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-redos-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const write = (content: string) => {
  const filePath = path.join(dir, 'x.RPT');
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

const base = { caseSensitive: true, severity: 'all' } as const;
const CATASTROPHIC = `${'a'.repeat(45)}!`;

describe('regex search is bounded (AC-2)', () => {
  it('stops a catastrophic pattern at the time budget and keeps the matches found so far', async () => {
    const { filePath, fileSize } = write(`${CATASTROPHIC}\nxa\n`);
    const started = Date.now();

    const res = await searchLogFile({
      ...base,
      filePath,
      fileSize,
      query: '(a+)+$',
      mode: 'regex',
      chunkBytes: 8,
      maxDurationMs: 400,
    });

    expect(Date.now() - started).toBeLessThan(4_000);
    expect(res.truncated).toBe(true);
    expect(res.matches.map(m => m.line)).toEqual(['xa']);
  });

  it('leaves no worker thread running after the search', async () => {
    const { filePath, fileSize } = write(`${CATASTROPHIC}\nxa\n`);
    const ports = () => process.getActiveResourcesInfo().filter(name => name === 'MessagePort');
    const before = ports().length;

    await searchLogFile({
      ...base,
      filePath,
      fileSize,
      query: '(a+)+$',
      mode: 'regex',
      chunkBytes: 8,
      maxDurationMs: 300,
    });
    await new Promise(resolve => setTimeout(resolve, 200));

    expect(ports().length).toBeLessThanOrEqual(before);
  });

  it('still reports an invalid regex before opening the file', async () => {
    const { filePath, fileSize } = write('a\n');

    await expect(
      searchLogFile({ ...base, filePath, fileSize, query: '[x', mode: 'regex' }),
    ).rejects.toBeInstanceOf(InvalidSearchRegexError);
  });

  it('matches a normal regex over several chunks', async () => {
    const { filePath, fileSize } = write('id=1\nid=x\nid=22\n');

    const res = await searchLogFile({
      ...base,
      filePath,
      fileSize,
      query: 'id=\\d+',
      mode: 'regex',
      chunkBytes: 6,
    });

    expect(res.matches.map(m => m.line)).toEqual(['id=1', 'id=22']);
    expect(res.truncated).toBe(false);
  });

  it('keeps literal modes on the calling thread and unaffected', async () => {
    const { filePath, fileSize } = write(`${CATASTROPHIC}\nxa\n`);

    const sensitive = await searchLogFile({
      ...base,
      filePath,
      fileSize,
      query: 'xa',
      mode: 'text',
    });
    const insensitive = await searchLogFile({
      ...base,
      caseSensitive: false,
      filePath,
      fileSize,
      query: 'XA',
      mode: 'text',
    });

    expect(sensitive.matches.map(m => m.line)).toEqual(['xa']);
    expect(insensitive.matches.map(m => m.line)).toEqual(['xa']);
  });

  it('closes the matcher when the file cannot be opened', async () => {
    await expect(
      searchLogFile({
        ...base,
        filePath: path.join(dir, 'missing.RPT'),
        fileSize: 10,
        query: 'a+',
        mode: 'regex',
      }),
    ).rejects.toThrow();
  });
});
