/**
 * Failure paths of log cleanup and restore (DSM-00383, DSM-00384, DSM-00389): filesystem errors,
 * containment refusals, zip32 limits and damaged archives. `node:fs/promises`, the path-safety
 * helpers and fflate pass through to the real modules unless a test injects a fault.
 */
import type * as Fflate from 'fflate';
import { zipSync } from 'fflate';
import type * as Fs from 'node:fs';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import type * as FsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Contracts from '@aegis/api-contracts';
import { LOG_RETENTION_DEFAULTS } from '@aegis/api-contracts';

import { readExact, readZipEntries } from '../archive/zip-reader';
import type * as PathSafety from '../server/server-path-safety';

import { selectZip32Files, writeDailyZipAtomic } from './server-log-archive-zip';
import { executeLogCleanup } from './server-log-cleanup';
import {
  type DiscoveredLogFile,
  planLogCleanup,
  scanServerLogArchives,
  scanServerLogFiles,
} from './server-log-inventory';
import { restoreLogArchive } from './server-log-restore';

const faults = vi.hoisted(() => ({
  fs: {} as Record<string, ((real: unknown) => unknown) | undefined>,
  contained: null as ((candidate: string) => boolean) | null,
  unresolvable: null as ((dir: string) => boolean) | null,
  zip: null as 'error' | 'silent' | null,
  looseArchivePattern: false,
}));

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof Fs>();
  const mocked = { ...actual, createReadStream: vi.fn(actual.createReadStream) };
  return { ...mocked, default: mocked };
});

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof FsPromises>();
  const wrap =
    (name: keyof typeof actual) =>
    (...args: unknown[]) => {
      const real = actual[name] as (...a: unknown[]) => unknown;
      const fault = faults.fs[name];
      return fault ? fault(() => real(...args))(...args) : real(...args);
    };
  const mocked = {
    ...actual,
    access: wrap('access'),
    link: wrap('link'),
    lstat: wrap('lstat'),
    open: wrap('open'),
    readdir: wrap('readdir'),
    unlink: wrap('unlink'),
  };
  return { ...mocked, default: mocked };
});

vi.mock('../server/server-path-safety', async importOriginal => {
  const actual = await importOriginal<typeof PathSafety>();
  return {
    ...actual,
    isPathContainedWithin: (...args: Parameters<typeof actual.isPathContainedWithin>) =>
      (faults.contained?.(args[0]) ?? true) && actual.isPathContainedWithin(...args),
    safeRealpath: (dir: string) => (faults.unresolvable?.(dir) ? null : actual.safeRealpath(dir)),
  };
});

vi.mock('fflate', async importOriginal => {
  const actual = await importOriginal<typeof Fflate>();
  class FaultyZip extends actual.Zip {
    constructor(callback: ConstructorParameters<typeof actual.Zip>[0]) {
      super((err, chunk, final) => {
        if (!callback || faults.zip === 'silent') {
          return;
        }
        const failure = faults.zip === 'error' ? new Error('deflate failed') : err;
        callback(failure as Parameters<typeof callback>[0], chunk, final);
      });
    }
  }
  return { ...actual, Zip: FaultyZip };
});

vi.mock('@aegis/api-contracts', async importOriginal => {
  const actual = await importOriginal<typeof Contracts>();
  return {
    ...actual,
    get LOG_ARCHIVE_FILE_PATTERN() {
      return faults.looseArchivePattern ? /\.zip$/ : actual.LOG_ARCHIVE_FILE_PATTERN;
    },
  };
});

const NOW = new Date('2026-12-17T12:00:00.000Z');
const OLD = new Date('2026-12-05T10:00:00.000Z');
const fsError = (code: string) => Object.assign(new Error(code), { code });

let root: string;
let profiles: string;
let archives: string;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'dsm-log-faults-'));
  profiles = path.join(root, 'profiles');
  archives = path.join(root, 'archives');
  mkdirSync(profiles);
  mkdirSync(archives);
});

afterEach(() => {
  faults.fs = {};
  faults.contained = null;
  faults.unresolvable = null;
  faults.zip = null;
  faults.looseArchivePattern = false;
  rmSync(root, { recursive: true, force: true });
});

function writeOld(name: string, content = 'line\n'): string {
  const full = path.join(profiles, name);
  writeFileSync(full, content);
  utimesSync(full, OLD, OLD);
  return full;
}

const logFile = (name: string, size: number, modifiedAt = OLD): DiscoveredLogFile => ({
  category: 'rpt',
  name,
  path: path.join(profiles, name),
  size,
  modifiedAt,
});

function cleanup(overrides: Partial<typeof LOG_RETENTION_DEFAULTS> = {}) {
  return executeLogCleanup({
    server: { id: 'srv', status: 'stopped' },
    activity: { profiles: 'idle', install: 'idle' },
    profilesDir: profiles,
    logArchivesRoot: archives,
    // No age limit unless a test sets one: eviction is not what most cases are about.
    policy: { ...LOG_RETENTION_DEFAULTS, archiveRetentionDays: null, ...overrides },
    trigger: 'manual',
    now: NOW,
  });
}

describe('zip32 limits and archive writing', () => {
  it('skips and reports a file over the size limit but keeps the rest of the day', () => {
    const result = selectZip32Files(
      '2026-12-05',
      [logFile('big.RPT', 11), logFile('ok.RPT', 10)],
      10,
    );
    expect(result.files.map(f => f.name)).toEqual(['ok.RPT']);
    expect(result.errors).toEqual(["Skipped 'big.RPT': too large for a zip archive."]);
  });

  it.each([
    ['bytes', 10, 100],
    ['entries', 100, 1],
  ])('skips the whole day when together over the %s limit', (_label, maxBytes, maxEntries) => {
    const result = selectZip32Files(
      '2026-12-05',
      [logFile('a.RPT', 6), logFile('b.RPT', 6)],
      maxBytes,
      maxEntries,
    );
    expect(result.files).toEqual([]);
    expect(result.errors).toEqual([
      'Skipped the logs of 2026-12-05: together they are too large for a zip archive.',
    ]);
  });

  it.each([new Date(0), new Date('2150-01-01T00:00:00Z')])(
    'archives a file whose mtime %s is outside the zip date range',
    async modifiedAt => {
      writeOld('a.RPT');
      const { archiveBytes } = await writeDailyZipAtomic(
        archives,
        'logs-2026-12-05.zip',
        [logFile('a.RPT', 5, modifiedAt)],
        process.platform,
      );
      expect(archiveBytes).toBe(statSync(path.join(archives, 'logs-2026-12-05.zip')).size);
    },
  );

  it.each([
    ['error', 'deflate failed'],
    ['silent', 'produced an empty file'],
  ] as const)('keeps the source and no .tmp when the zip is %s', async (mode, message) => {
    writeOld('a.RPT');
    faults.zip = mode;

    const summary = await cleanup();

    expect(summary.errors[0]).toContain(message);
    expect(summary.archivedFiles).toBe(0);
    expect(readdirSync(profiles)).toEqual(['a.RPT']);
    expect(readdirSync(path.join(archives, 'srv'))).toEqual([]);
  });

  it('refuses an archive path that escapes the archive directory', async () => {
    faults.contained = () => false;
    await expect(
      writeDailyZipAtomic(archives, 'logs-2026-12-05.zip', [], process.platform),
    ).rejects.toThrow('escaped');
    expect(readdirSync(archives)).toEqual([]);
  });
});

describe('cleanup failures', () => {
  it('reports logs too large for a zip and creates no archive for that day', async () => {
    writeOld('huge.RPT');
    faults.fs.lstat = real => async () => {
      const info = await (real as () => Promise<{ size: number }>)();
      return Object.assign(info, { size: 0xffff_ffff });
    };

    const summary = await cleanup();

    expect(summary.archivesCreated).toBe(0);
    expect(summary.errors).toEqual(["Skipped 'huge.RPT': too large for a zip archive."]);
    expect(readdirSync(profiles)).toEqual(['huge.RPT']);
  });

  it('keeps the source when every archive file name is taken', async () => {
    writeOld('a.RPT');
    faults.fs.access = () => async () => undefined;

    const summary = await cleanup();

    expect(summary.errors[0]).toContain('Unable to allocate archive filename for 2026-12-05.');
    expect(readdirSync(profiles)).toEqual(['a.RPT']);
  });

  it('reports files it could not remove: archived log and crash dump', async () => {
    writeOld('a.RPT');
    writeOld('d.mdmp');
    faults.fs.unlink = () => async () => {
      throw fsError('EPERM');
    };

    const summary = await cleanup({ maxCrashDumps: 0 });

    expect(summary.errors).toEqual([
      "Failed to remove archived log 'a.RPT': EPERM",
      "Failed to delete crash dump 'd.mdmp': EPERM",
    ]);
    expect(summary.deletedLogs).toBe(0);
    expect(summary.deletedDumps).toBe(0);
  });

  it('reports a log and an archive it could not delete', async () => {
    writeOld('a.RPT');
    mkdirSync(path.join(archives, 'srv'));
    writeFileSync(path.join(archives, 'srv', 'logs-2026-01-01.zip'), 'x');
    faults.fs.unlink = () => async () => {
      throw fsError('EPERM');
    };

    const summary = await cleanup({ archiveEnabled: false, archiveRetentionDays: 30 });

    expect(summary.errors).toEqual([
      "Failed to delete log 'a.RPT': EPERM",
      "Failed to delete archive 'logs-2026-01-01.zip': EPERM",
    ]);
    expect(summary.deletedArchives).toBe(0);
  });

  it('does not count a file that vanished before it could be removed', async () => {
    writeOld('a.RPT');
    faults.fs.unlink = () => async () => {
      throw fsError('ENOENT');
    };

    const summary = await cleanup({ archiveEnabled: false });

    expect(summary.errors).toEqual([]);
    expect(summary.deletedLogs).toBe(0);
    expect(summary.reclaimedBytes).toBe(0);
  });

  it('refuses to unlink a path that no longer resolves inside profiles/', async () => {
    const file = writeOld('a.RPT');
    let checks = 0;
    // Contained while scanned, escaped by the time it is removed.
    faults.contained = candidate => path.basename(candidate) !== 'a.RPT' || ++checks === 1;

    const summary = await cleanup({ archiveEnabled: false });

    expect(summary.errors).toEqual([
      "Failed to delete log 'a.RPT': Refused to unlink path outside root: a.RPT",
    ]);
    expect(existsSync(file)).toBe(true);
  });

  it('keeps the sources when the archive directory cannot be resolved', async () => {
    writeOld('a.RPT');
    faults.unresolvable = dir => path.basename(dir) === 'srv';

    const summary = await cleanup();

    expect(summary.errors).toEqual(['Failed to resolve archive directory after creation.']);
    expect(readdirSync(profiles)).toEqual(['a.RPT']);
  });
});

describe('two-folder failures (DSM-00441)', () => {
  /** Appends to `name` just before the `nth` lstat of it: the first one is the scan. */
  function appendBeforeLstat(name: string, nth: number): void {
    let seen = 0;
    faults.fs.lstat = real => async (target: unknown) => {
      if (path.basename(String(target)) === name && ++seen === nth) {
        writeFileSync(path.join(profiles, name), 'more', { flag: 'a' });
      }
      return (real as () => Promise<unknown>)();
    };
  }

  it.each([true, false])(
    'keeps a log written since the scan (archiving %s)',
    async archiveEnabled => {
      const file = writeOld('server_console.log');
      appendBeforeLstat('server_console.log', 2);

      const summary = await cleanup({ archiveEnabled });

      expect(readFileSync(file, 'utf8')).toBe('line\nmore');
      expect(summary.skippedActiveFiles).toBe(1);
      expect(summary.deletedLogs).toBe(0);
      expect(summary.errors).toEqual([]);
    },
  );

  it('archives the rest of a day when one file cannot be opened, and reports it', async () => {
    writeOld('bad.RPT', 'secret-content');
    writeOld('good.RPT');
    faults.fs.open = real => async (target: unknown) => {
      if (path.basename(String(target)) === 'bad.RPT') {
        throw fsError('EACCES');
      }
      return (real as () => Promise<unknown>)();
    };

    const summary = await cleanup();

    expect(summary.errors).toEqual(["Failed to read 'bad.RPT': EACCES"]);
    expect(summary.archivedFiles).toBe(1);
    expect(readdirSync(profiles)).toEqual(['bad.RPT']);
  });

  it('stays silent about a file that vanished before it was opened', async () => {
    writeOld('gone.RPT');
    faults.fs.open = () => async () => {
      throw fsError('ENOENT');
    };

    const summary = await cleanup();

    expect(summary.errors).toEqual([]);
    expect(summary.archivesCreated).toBe(0);
  });

  it.each([
    ['EPERM', ["Failed to read 'a.RPT': EPERM"]],
    ['ENOENT', []],
  ])('reports a scan lstat failing with %s only when the file exists', async (code, errors) => {
    writeOld('a.RPT');
    faults.fs.lstat = () => async () => {
      throw fsError(code);
    };

    const summary = await cleanup();

    expect(summary.errors).toEqual(errors);
    expect(readdirSync(profiles)).toEqual(['a.RPT']);
  });

  it.each([
    ['EACCES', ['Failed to read a log folder: EACCES']],
    ['ENOENT', []],
  ])('cleans the install folder when reading profiles/ fails with %s', async (code, errors) => {
    writeOld('a.RPT');
    const install = path.join(root, 'install');
    mkdirSync(install);
    writeFileSync(path.join(install, 'b.RPT'), 'x');
    utimesSync(path.join(install, 'b.RPT'), OLD, OLD);
    faults.fs.readdir = real => async (target: unknown) => {
      if (path.basename(String(target)) === 'profiles') {
        throw fsError(code);
      }
      return (real as () => Promise<unknown>)();
    };

    const summary = await executeLogCleanup({
      server: { id: 'srv', status: 'stopped' },
      activity: { profiles: 'idle', install: 'idle' },
      profilesDir: profiles,
      installDir: install,
      logArchivesRoot: archives,
      policy: { ...LOG_RETENTION_DEFAULTS, archiveRetentionDays: null },
      trigger: 'manual',
      now: NOW,
    });

    expect(summary.errors).toEqual(errors);
    expect(summary.archivedFiles).toBe(1);
    expect(readdirSync(install)).toEqual([]);
    expect(readdirSync(profiles)).toEqual(['a.RPT']);
  });

  it('removes nothing through a folder that stops resolving after the scan', async () => {
    writeOld('a.RPT');
    let calls = 0;
    faults.unresolvable = dir => path.basename(dir) === 'profiles' && ++calls > 1;

    const summary = await cleanup({ archiveEnabled: false });

    expect(summary.deletedLogs).toBe(0);
    expect(readdirSync(profiles)).toEqual(['a.RPT']);
  });
});

describe('scan guards', () => {
  it('returns nothing for a missing profiles folder or one that is a file', async () => {
    expect(await scanServerLogFiles(path.join(root, 'missing'))).toEqual([]);
    const file = writeOld('a.RPT');
    expect(await scanServerLogFiles(file)).toEqual([]);
    expect(await scanServerLogArchives(file)).toEqual([]);
  });

  it('ignores symlinks, escaped paths and directories named like logs or archives', async () => {
    writeOld('escaped.RPT');
    mkdirSync(path.join(profiles, 'folder.RPT'));
    mkdirSync(path.join(profiles, 'logs-2026-01-01.zip'));
    writeFileSync(path.join(profiles, 'logs-2026-01-02.zip'), 'x');
    faults.contained = candidate =>
      !['escaped.RPT', 'logs-2026-01-02.zip'].includes(path.basename(candidate));

    expect(await scanServerLogFiles(profiles)).toEqual([]);
    expect(await scanServerLogArchives(profiles)).toEqual([]);

    // Symlinks need a privilege on Windows, so the directory entry is faked.
    faults.fs.readdir = () => async () => [{ name: 'link.RPT', isSymbolicLink: () => true }];
    expect(await scanServerLogFiles(profiles)).toEqual([]);
  });

  it('ignores an archive name without a date even if the name pattern accepts it', async () => {
    writeFileSync(path.join(archives, 'other.zip'), 'x');
    faults.looseArchivePattern = true;
    expect(await scanServerLogArchives(archives)).toEqual([]);
  });

  it('evicts every archive, then stops, when nothing fits the size cap', () => {
    const archive = {
      fileName: 'logs-2026-12-16.zip',
      date: '2026-12-16',
      sizeBytes: 1,
      createdAt: NOW.toISOString(),
      createdAtDate: NOW,
      path: 'x',
    };
    const plan = planLogCleanup({
      logs: [],
      archives: [archive],
      policy: { ...LOG_RETENTION_DEFAULTS, maxArchiveBytes: -1 },
      activity: { profiles: 'idle', install: 'idle' },
      now: NOW,
    });
    expect(plan.archivesToDelete).toEqual([archive]);
  });
});

describe('damaged archives', () => {
  const NAME = 'logs-2026-12-09.zip';
  const CONTENT = new TextEncoder().encode('line\n'.repeat(100));

  /** A one-entry zip, changed by `corrupt` (which gets the central directory offset). */
  function writeArchive(corrupt: (bytes: Buffer, directory: number) => void = () => undefined) {
    const bytes = Buffer.from(zipSync({ 'a.ADM': CONTENT }));
    corrupt(bytes, bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])));
    const archivePath = path.join(archives, NAME);
    writeFileSync(archivePath, bytes);
    return { archivePath, archiveFileName: NAME, profilesDir: profiles };
  }

  it.each([
    ['local header signature', (b: Buffer) => b.writeUInt32LE(0, 0)],
    ['compression method', (b: Buffer, d: number) => b.writeUInt16LE(12, d + 10)],
    ['declared size too small', (b: Buffer, d: number) => b.writeUInt32LE(1, d + 24)],
    ['declared size too large', (b: Buffer, d: number) => b.writeUInt32LE(9999, d + 24)],
    ['checksum', (b: Buffer, d: number) => b.writeUInt32LE(1, d + 16)],
    // The deflate stream starts after the 30-byte header and the 5-byte name.
    ['deflate stream', (b: Buffer) => b.fill(0xff, 35, 40)],
    ['total size over zip32', (b: Buffer, d: number) => b.writeUInt32LE(0xffff_fff0, d + 24)],
    ['directory signature', (b: Buffer, d: number) => b.writeUInt32LE(0, d)],
    ['directory offset', (b: Buffer) => b.writeUInt32LE(0xffff_ff00, b.length - 6)],
  ])('rejects a bad %s and leaves no file', async (_label, corrupt) => {
    await expect(restoreLogArchive(writeArchive(corrupt))).rejects.toMatchObject({
      name: 'ZipArchiveInvalidError',
    });
    expect(readdirSync(profiles)).toEqual([]);
  });

  it('rejects a read past the end of the file', async () => {
    const { archivePath } = writeArchive();
    const { open } = await vi.importActual<typeof FsPromises>('node:fs/promises');
    const handle = await open(archivePath, 'r');
    try {
      await expect(readExact(handle, statSync(archivePath).size - 1, 4)).rejects.toThrow('damaged');
      await expect(readZipEntries(handle)).resolves.toHaveLength(1);
    } finally {
      await handle.close();
    }
  });

  it('counts a target that already exists at link time as skipped', async () => {
    faults.fs.link = () => async () => {
      throw fsError('EEXIST');
    };
    await expect(restoreLogArchive(writeArchive())).resolves.toMatchObject({
      restoredFiles: 0,
      skippedExisting: 1,
    });
    expect(readdirSync(profiles)).toEqual([]);
  });

  it.each(['EPERM', 'ENOTSUP', 'ENOSYS'])(
    'restores by rename when link fails with %s (no hard links)',
    async code => {
      faults.fs.link = () => async () => {
        throw fsError(code);
      };
      await expect(restoreLogArchive(writeArchive())).resolves.toMatchObject({
        restoredFiles: 1,
        skippedExisting: 0,
        restoredBytes: CONTENT.length,
      });
      expect(readdirSync(profiles)).toEqual(['a.ADM']);
      expect(readFileSync(path.join(profiles, 'a.ADM'))).toEqual(Buffer.from(CONTENT));
    },
  );

  it('does not overwrite a target that appears before the rename fallback', async () => {
    const target = path.join(profiles, 'a.ADM');
    faults.fs.link = () => async () => {
      writeFileSync(target, 'newer');
      throw fsError('EPERM');
    };
    await expect(restoreLogArchive(writeArchive())).resolves.toMatchObject({
      restoredFiles: 0,
      skippedExisting: 1,
    });
    expect(readdirSync(profiles)).toEqual(['a.ADM']);
    expect(readFileSync(target, 'utf8')).toBe('newer');
  });

  it('reports any other link error for the entry', async () => {
    faults.fs.link = () => async () => {
      throw fsError('EACCES');
    };
    await expect(restoreLogArchive(writeArchive())).resolves.toMatchObject({
      restoredFiles: 0,
      errors: [expect.stringMatching(/^Failed to restore 'a\.ADM': .*EACCES/)],
    });
    expect(readdirSync(profiles)).toEqual([]);
  });

  it('does not rename over a target whose existence cannot be checked', async () => {
    faults.fs.link = () => async () => {
      // From here on the existence check fails with something other than "not found".
      faults.fs.lstat = () => async () => {
        throw fsError('EIO');
      };
      throw fsError('EPERM');
    };
    await expect(restoreLogArchive(writeArchive())).resolves.toMatchObject({
      restoredFiles: 0,
      errors: [expect.stringMatching(/^Failed to restore 'a\.ADM': .*EIO/)],
    });
    expect(readdirSync(profiles)).toEqual([]);
  });

  it('reports a failed open of the target without opening a read stream', async () => {
    const options = writeArchive();
    let archiveClosed = false;
    faults.fs.open = real => async (_file: unknown, flags: unknown) => {
      if (flags === 'wx') {
        throw fsError('EMFILE');
      }
      const handle = await (real as () => Promise<FsPromises.FileHandle>)();
      const close = handle.close.bind(handle);
      handle.close = async () => {
        archiveClosed = true;
        await close();
      };
      return handle;
    };
    vi.mocked(createReadStream).mockClear();

    await expect(restoreLogArchive(options)).resolves.toMatchObject({
      restoredFiles: 0,
      errors: [expect.stringMatching(/^Failed to restore 'a\.ADM': .*EMFILE/)],
    });

    expect(createReadStream).not.toHaveBeenCalled();
    expect(archiveClosed).toBe(true);
    expect(readdirSync(profiles)).toEqual([]);
  });

  it('reports a write error and removes the temp file', async () => {
    const options = writeArchive();
    faults.fs.open = real => async (_file: unknown, flags: unknown) => {
      const handle = await (real as () => Promise<FsPromises.FileHandle>)();
      if (flags === 'wx') {
        handle.writeFile = () => Promise.reject(fsError('ENOSPC'));
      }
      return handle;
    };

    await expect(restoreLogArchive(options)).resolves.toMatchObject({
      restoredFiles: 0,
      errors: [expect.stringMatching(/^Failed to restore 'a\.ADM': .*ENOSPC/)],
    });
    expect(readdirSync(profiles)).toEqual([]);
  });

  it('fails the profiles entries when their folder cannot be resolved', async () => {
    const options = writeArchive();
    faults.unresolvable = () => true;
    await expect(restoreLogArchive(options)).resolves.toMatchObject({
      restoredFiles: 0,
      errors: [expect.stringMatching(/^Failed to restore 'a\.ADM': .*Failed to resolve profiles/)],
    });
  });

  function writeMixedArchive(names: string[]) {
    const archivePath = path.join(archives, NAME);
    writeFileSync(archivePath, zipSync(Object.fromEntries(names.map(name => [name, CONTENT]))));
    return { archivePath, archiveFileName: NAME, profilesDir: profiles };
  }

  it('restores the other entries when one cannot be written, and reports that one', async () => {
    const options = writeMixedArchive(['a.ADM', 'b.ADM', 'c.ADM']);
    faults.fs.link = real => async (_tmp: unknown, target: unknown) => {
      if (path.basename(String(target)) === 'b.ADM') {
        throw fsError('EACCES');
      }
      return (real as () => Promise<void>)();
    };

    const result = await restoreLogArchive(options);

    expect(result.restoredFiles).toBe(2);
    expect(result.errors).toEqual(["Failed to restore 'b.ADM': EACCES"]);
    expect(readdirSync(profiles).sort()).toEqual(['a.ADM', 'c.ADM']);
  });

  it('restores install entries when the profiles folder cannot be created', async () => {
    const install = path.join(root, 'install');
    mkdirSync(install);
    const blocker = path.join(root, 'blocker');
    writeFileSync(blocker, 'a file, not a folder');
    const options = writeMixedArchive(['a.ADM', 'install/b.ADM']);

    const result = await restoreLogArchive({
      ...options,
      profilesDir: path.join(blocker, 'profiles'),
      installDir: install,
    });

    expect(result).toMatchObject({ restoredFiles: 1, restoredFolders: ['install'] });
    expect(result.errors).toEqual([expect.stringMatching(/^Failed to restore 'a\.ADM': /)]);
    expect(readdirSync(install)).toEqual(['b.ADM']);
  });

  it('skips an entry whose target would leave the profiles folder', async () => {
    const options = writeArchive();
    faults.contained = () => false;
    await expect(restoreLogArchive(options)).resolves.toMatchObject({
      restoredFiles: 0,
      skippedExisting: 0,
    });
    expect(readdirSync(profiles)).toEqual([]);
  });
});
