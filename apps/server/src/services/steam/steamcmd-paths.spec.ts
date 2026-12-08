import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ServiceError } from '../service-error';

import type { SteamPathService } from './steam-path.service';
import {
  checkStorageFolder,
  requireSteamCmdPath,
  resolveSteamCmdBinary,
  steamCmdWorkingDir,
} from './steamcmd-paths';

// AC-8, AC-10, AC-11: an unset SteamCMD path never resolves to the Aegis working directory.

function caught(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return undefined;
}

const UNSET_OR_RELATIVE = [
  ['unset', null],
  ['empty', ''],
  ['blank', '   '],
  ['relative', 'steamcmd'],
  ['dot-relative', './steamcmd.exe'],
] as const;

describe('steamcmd-paths', () => {
  let workDir: string;

  beforeEach(() => {
    // Stands in for the Aegis working directory; chdir is not allowed in worker threads.
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-aegis-cwd-'));
    fs.writeFileSync(path.join(workDir, 'steamcmd.exe'), '');
    fs.writeFileSync(path.join(workDir, 'steamcmd.sh'), '');
    vi.spyOn(process, 'cwd').mockReturnValue(workDir);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  describe('requireSteamCmdPath (AC-8)', () => {
    it.each(UNSET_OR_RELATIVE)(
      'refuses an %s path with 409 INVALID_STEAMCMD_PATH',
      (_name, value) => {
        const err = caught(() => requireSteamCmdPath(value));

        expect(err).toBeInstanceOf(ServiceError);
        expect(err).toMatchObject({
          statusCode: 409,
          errorCode: 'INVALID_STEAMCMD_PATH',
          message: 'The SteamCMD path is not configured.',
        });
        expect((err as ServiceError).fieldErrors).toBeUndefined();
      },
    );

    it('returns an absolute path unchanged', () => {
      const absolute = path.join(os.tmpdir(), 'steamcmd', 'steamcmd.exe');

      expect(requireSteamCmdPath(absolute)).toBe(absolute);
    });

    it.runIf(process.platform !== 'win32')(
      'refuses a Windows drive path on a Linux host, where it would resolve under the working directory',
      () => {
        expect(caught(() => requireSteamCmdPath('C:\\steamcmd\\steamcmd.exe'))).toMatchObject({
          errorCode: 'INVALID_STEAMCMD_PATH',
        });
      },
    );

    it.runIf(process.platform === 'win32')('accepts a Windows drive path on a Windows host', () => {
      expect(requireSteamCmdPath('C:\\steamcmd\\steamcmd.exe')).toBe('C:\\steamcmd\\steamcmd.exe');
    });
  });

  describe('resolveSteamCmdBinary (AC-8)', () => {
    it.each(UNSET_OR_RELATIVE)(
      'rejects an %s path before touching the filesystem, though the working directory holds a SteamCMD binary',
      async (_name, value) => {
        const stat = vi.spyOn(fs.promises, 'stat');

        await expect(resolveSteamCmdBinary(value)).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'INVALID_STEAMCMD_PATH',
        });
        expect(stat).not.toHaveBeenCalled();
      },
    );

    it('resolves a configured folder to the binary inside it', async () => {
      const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steamcmd-bin-'));
      try {
        fs.writeFileSync(path.join(binDir, 'steamcmd.sh'), '');

        expect(await resolveSteamCmdBinary(binDir)).toBe(path.join(binDir, 'steamcmd.sh'));
      } finally {
        fs.rmSync(binDir, { recursive: true, force: true });
      }
    });
  });

  describe('steamCmdWorkingDir (AC-11)', () => {
    const binary = () => path.join(os.tmpdir(), 'dsm-no-such-bin-dir', 'steamcmd.exe');

    it.each([
      ['unset', null],
      ['empty', ''],
    ] as const)('starts in the binary folder when the working folder is %s', async (_n, meta) => {
      const dir = await steamCmdWorkingDir(meta, binary());

      expect(dir).toBe(path.dirname(binary()));
      expect(dir).not.toBe(workDir);
    });

    it('starts in the binary folder when the working folder does not exist', async () => {
      const missing = path.join(workDir, 'missing-meta');

      expect(await steamCmdWorkingDir(missing, binary())).toBe(path.dirname(binary()));
    });

    it('starts in the working folder when it exists', async () => {
      const meta = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-meta-'));
      try {
        expect(await steamCmdWorkingDir(meta, binary())).toBe(meta);
      } finally {
        fs.rmSync(meta, { recursive: true, force: true });
      }
    });
  });

  describe('checkStorageFolder (AC-10)', () => {
    let paths: {
      validateStoragePath: ReturnType<typeof vi.fn>;
      getAvailableDiskSpace: ReturnType<typeof vi.fn>;
    };
    const asService = () => paths as unknown as SteamPathService;

    beforeEach(() => {
      paths = {
        validateStoragePath: vi.fn().mockResolvedValue({ valid: true, freeBytes: 2 * 1024 ** 3 }),
        getAvailableDiskSpace: vi.fn().mockResolvedValue(7 * 1024 ** 3),
      };
    });

    it.each([
      ['unset', null],
      ['empty', ''],
    ] as const)(
      'reports an %s folder as not writable, free space unknown and not a failure',
      async (_n, value) => {
        const logs: string[] = [];

        const result = await checkStorageFolder(asService(), value, 'Meta path', logs);

        expect(result).toEqual({ writable: false, freeBytes: null, ok: true });
        expect(logs).toHaveLength(1);
        expect(logs[0]).toMatch(/Meta path check: NOT CONFIGURED$/);
        expect(paths.validateStoragePath).not.toHaveBeenCalled();
        expect(paths.getAvailableDiskSpace).not.toHaveBeenCalled();
      },
    );

    it('reports a writable folder with the free space from the check', async () => {
      const logs: string[] = [];

      const result = await checkStorageFolder(asService(), '/srv/workshop', 'Workshop path', logs);

      expect(result).toEqual({ writable: true, freeBytes: 2 * 1024 ** 3, ok: true });
      expect(paths.validateStoragePath).toHaveBeenCalledWith('/srv/workshop');
      expect(paths.getAvailableDiskSpace).not.toHaveBeenCalled();
      expect(logs[0]).toMatch(/Workshop path check: WRITABLE \(2\.00 GB free\)$/);
    });

    it('fails a configured folder that is not writable and measures its free space', async () => {
      paths.validateStoragePath.mockResolvedValue({ valid: false });
      const logs: string[] = [];

      const result = await checkStorageFolder(asService(), '/srv/meta', 'Meta path', logs);

      expect(result).toEqual({ writable: false, freeBytes: 7 * 1024 ** 3, ok: false });
      expect(paths.getAvailableDiskSpace).toHaveBeenCalledWith('/srv/meta');
      expect(logs[0]).toMatch(/Meta path check: UNWRITABLE \(7\.00 GB free\)$/);
    });

    it('reports null free space when the volume cannot be measured', async () => {
      paths.validateStoragePath.mockResolvedValue({ valid: true });
      paths.getAvailableDiskSpace.mockResolvedValue(undefined);
      const logs: string[] = [];

      const result = await checkStorageFolder(asService(), '/srv/meta', 'Meta path', logs);

      expect(result).toEqual({ writable: true, freeBytes: null, ok: true });
      expect(logs[0]).toContain('free space unknown');
    });
  });
});
