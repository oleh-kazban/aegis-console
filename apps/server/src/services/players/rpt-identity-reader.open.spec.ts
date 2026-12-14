import fs from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { STEAM_BOB } from './__fixtures__/rpt';
import {
  append,
  DAY,
  FILE,
  installDir,
  line,
  names,
  NOW,
  profileDir,
  reader,
  server,
  stored,
  useRptReaderHarness,
  warn,
  write,
} from './__fixtures__/rpt-reader-harness';

// Pass-through spies: the link and swap cases cannot use real links on every host.
vi.mock('node:fs/promises', async importActual => {
  const actual = await importActual<typeof import('node:fs/promises')>();
  return { ...actual, lstat: vi.fn(actual.lstat), open: vi.fn(actual.open) };
});

const realFs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
const fsError = (code: string) => Object.assign(new Error(code), { code });

useRptReaderHarness();

beforeEach(() => {
  vi.mocked(open).mockClear();
  vi.mocked(lstat).mockClear();
});

describe('RptIdentityReader, opening a log', () => {
  it('opens the path before it checks it, and only once', async () => {
    write(FILE, line('10:00:01'));

    await reader().scan(server);

    expect(open).toHaveBeenCalledTimes(1);
    expect(lstat).toHaveBeenCalledTimes(1);
    expect(vi.mocked(open).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(lstat).mock.invocationCallOrder[0],
    );
    expect(names()).toEqual(['Alice']);
  });

  // POSIX only: Windows has neither flag.
  it.skipIf(fs.constants.O_NOFOLLOW === undefined)(
    'asks the system not to follow a link or wait on a FIFO',
    async () => {
      write(FILE, line('10:00:01'));

      await reader().scan(server);

      const flags = Number(vi.mocked(open).mock.calls[0][1]);
      expect(flags & fs.constants.O_NOFOLLOW).toBe(fs.constants.O_NOFOLLOW);
      expect(flags & fs.constants.O_NONBLOCK).toBe(fs.constants.O_NONBLOCK);
    },
  );

  it('reads nothing when the opened file is not the one at the path', async () => {
    write(FILE, line('10:00:01'));
    const outside = path.join(installDir, 'outside.txt');
    fs.writeFileSync(outside, line('10:00:02', 'Bob', STEAM_BOB));
    fs.utimesSync(outside, new Date(NOW), new Date(NOW));
    vi.mocked(open).mockImplementationOnce((_path, flags) => realFs.open(outside, flags));
    const scanner = reader();

    await scanner.scan(server);
    expect(stored()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();

    await scanner.scan(server);
    expect(names()).toEqual(['Alice']);
  });

  it.each([
    ['is not a file', { isFile: () => false }],
    ['is on another device', { dev: -1n }],
    ['has another file number', { ino: -1n }],
  ])('reads nothing when the entry at the path %s', async (_label, change) => {
    write(FILE, line('10:00:01'));
    vi.mocked(lstat).mockImplementationOnce(async target =>
      Object.assign(await realFs.lstat(target, { bigint: true }), change),
    );

    await reader().scan(server);

    expect(stored()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stays silent about a link that the system refuses to open', async () => {
    write(FILE, line('10:00:01'));
    vi.mocked(open).mockRejectedValueOnce(fsError('ELOOP'));
    vi.mocked(lstat).mockImplementationOnce(async target =>
      Object.assign(await realFs.lstat(target, { bigint: true }), { isFile: () => false }),
    );

    await reader().scan(server);

    expect(stored()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stays silent about a folder that cannot be opened', async () => {
    fs.mkdirSync(path.join(profileDir, FILE));
    vi.mocked(open).mockRejectedValueOnce(fsError('EISDIR'));

    await reader().scan(server);

    expect(warn).not.toHaveBeenCalled();
  });

  it('stays silent about an old file that cannot be opened', async () => {
    write(FILE, line('10:00:01'), NOW - 90 * DAY - 1000);
    vi.mocked(open).mockRejectedValueOnce(fsError('EACCES'));

    await reader().scan(server);

    expect(warn).not.toHaveBeenCalled();
  });

  it('stays silent about a finished file that cannot be opened', async () => {
    write(FILE, line('10:00:01'));
    const scanner = reader();
    await scanner.scan(server);
    vi.mocked(open).mockRejectedValueOnce(fsError('EACCES'));

    await scanner.scan(server);

    expect(warn).not.toHaveBeenCalled();
  });

  it('warns with the error code about new data it cannot open, and reads it later', async () => {
    const file = write(FILE, line('10:00:01'));
    const scanner = reader();
    await scanner.scan(server);
    append(file, line('10:00:02', 'Bob', STEAM_BOB));
    vi.mocked(open).mockRejectedValueOnce(fsError('EACCES'));

    await scanner.scan(server);
    expect(warn.mock.calls).toEqual([[{ serverId: 'a', reason: 'EACCES' }, expect.any(String)]]);
    expect(names()).toEqual(['Alice']);

    await scanner.scan(server);
    expect(names()).toEqual(['Alice', 'Bob']);
  });
});
