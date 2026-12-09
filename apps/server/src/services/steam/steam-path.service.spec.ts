import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SteamPathService, steamPathService } from './steam-path.service';

const fsp = fs.promises;

function fsError(code: string, message: string): Error {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

/** Every existence probe of the promise API reports "not found". */
function mockEverythingMissing(): void {
  for (const name of ['access', 'stat', 'lstat'] as const) {
    vi.spyOn(fsp, name).mockRejectedValue(fsError('ENOENT', 'no such file or directory'));
  }
}

describe('SteamPathService (apps/server/src/services/steam)', () => {
  let service: SteamPathService;

  beforeEach(() => {
    vi.restoreAllMocks();
    service = new SteamPathService();
  });

  describe('validateLexicalPath (GUARD-01)', () => {
    // Default host is Windows so every `C:\` case tests its named rule; POSIX cases override it.
    beforeEach(() => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    });

    it('accepts a drive path on a Windows host', () => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
      expect(service.validateLexicalPath('C:\\steamcmd\\steamcmd.exe').valid).toBe(true);
    });

    it('accepts a POSIX absolute path on a Linux host', () => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
      expect(service.validateLexicalPath('/usr/games/steamcmd').valid).toBe(true);
    });

    it('rejects empty or non-string paths', () => {
      expect(service.validateLexicalPath('').valid).toBe(false);
      expect(service.validateLexicalPath('   ').valid).toBe(false);
      // @ts-expect-error testing invalid type
      expect(service.validateLexicalPath(null).valid).toBe(false);
      // @ts-expect-error testing invalid type
      expect(service.validateLexicalPath(undefined).valid).toBe(false);
    });

    it('rejects path length exceeding 512 characters', () => {
      const longPath = 'C:\\' + 'a'.repeat(515);
      const res = service.validateLexicalPath(longPath);
      expect(res.valid).toBe(false);
      expect(res.message).toContain('between 1 and 512');
    });

    it('rejects paths containing null bytes', () => {
      expect(service.validateLexicalPath('C:\\steamcmd\0\\malicious').valid).toBe(false);
    });

    it('rejects directory traversal sequences', () => {
      expect(service.validateLexicalPath('C:\\steamcmd\\..\\windows\\system32').valid).toBe(false);
      expect(service.validateLexicalPath('/var/dayz/../etc/shadow').valid).toBe(false);
    });

    it('rejects control characters and segments made only of dots and spaces', () => {
      expect(service.validateLexicalPath('/var/dayz/a\nb').valid).toBe(false);
      expect(service.validateLexicalPath('/var/dayz/.../b').valid).toBe(false);
      expect(service.validateLexicalPath('C:\\steamcmd\\.. \\b').valid).toBe(false);
    });

    it('accepts ".." inside a folder name', () => {
      expect(service.validateLexicalPath('C:\\steamcmd\\a..b').valid).toBe(true);
      vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
      expect(service.validateLexicalPath('/var/dayz/my..mods').valid).toBe(true);
    });

    it('rejects invalid filesystem characters [<>"|?*]', () => {
      expect(service.validateLexicalPath('C:\\steamcmd\\<invalid>').valid).toBe(false);
      expect(service.validateLexicalPath('C:\\steamcmd\\pipe|name').valid).toBe(false);
      expect(service.validateLexicalPath('C:\\steamcmd\\wild*card').valid).toBe(false);
    });

    it('rejects relative paths', () => {
      expect(service.validateLexicalPath('relative\\path\\steamcmd').valid).toBe(false);
      expect(service.validateLexicalPath('./relative').valid).toBe(false);
      expect(service.validateLexicalPath('steamcmd').valid).toBe(false);
    });
  });

  describe('async filesystem API (R-CATCH-2)', () => {
    it('returns a promise from every method that touches the filesystem', async () => {
      const dir = os.tmpdir();
      const results = [
        service.validateSteamCmdPath(dir),
        service.validateStoragePath(dir),
        service.getAvailableDiskSpace(dir),
        service.getVolumeCapacity(dir),
      ];

      for (const result of results) {
        expect(result).toBeInstanceOf(Promise);
      }
      await Promise.all(results);
    });

    it('uses the promise-based fs API for the steamcmd and storage checks', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-async-api-'));
      try {
        fs.writeFileSync(path.join(tempDir, 'steamcmd.exe'), 'x');
        const stat = vi.spyOn(fsp, 'stat');
        const write = vi.spyOn(fsp, 'writeFile');
        const unlink = vi.spyOn(fsp, 'unlink');
        const statfs = vi.spyOn(fsp, 'statfs');

        await service.validateSteamCmdPath(tempDir);
        expect(stat).toHaveBeenCalled();

        await service.validateStoragePath(tempDir);
        expect(write).toHaveBeenCalledTimes(1);
        expect(unlink).toHaveBeenCalledTimes(1);
        expect(statfs).toHaveBeenCalled();
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('validateSteamCmdPath', () => {
    it('returns STORAGE_PATH_INVALID when lexical validation fails', async () => {
      const res = await service.validateSteamCmdPath('relative/steamcmd');
      expect(res.valid).toBe(false);
      expect(res.errorCode).toBe('STORAGE_PATH_INVALID');
    });

    it('returns INVALID_STEAMCMD_PATH when path does not exist on disk', async () => {
      const nonExistent =
        process.platform === 'win32'
          ? 'C:\\dsm_non_existent_steamcmd.exe'
          : '/dsm_non_existent_steamcmd';
      const res = await service.validateSteamCmdPath(nonExistent);
      expect(res.valid).toBe(false);
      expect(res.errorCode).toBe('INVALID_STEAMCMD_PATH');
      expect(res.message).toContain('does not exist');
    });

    it('returns INVALID_STEAMCMD_PATH when every existence probe reports not found', async () => {
      mockEverythingMissing();
      const target = path.join(os.tmpdir(), 'dsm-missing-steamcmd');

      const res = await service.validateSteamCmdPath(target);

      expect(res.valid).toBe(false);
      expect(res.errorCode).toBe('INVALID_STEAMCMD_PATH');
      expect(res.message).toContain('does not exist');
    });

    it('returns INVALID_STEAMCMD_PATH for directory missing both steamcmd.exe and steamcmd.sh', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-empty-cmd-'));
      try {
        const res = await service.validateSteamCmdPath(tempDir);
        expect(res.valid).toBe(false);
        expect(res.errorCode).toBe('INVALID_STEAMCMD_PATH');
        expect(res.message).toContain('does not contain steamcmd.exe or steamcmd.sh');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('returns valid: true for directory containing steamcmd.exe', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-win-cmd-'));
      try {
        fs.writeFileSync(path.join(tempDir, 'steamcmd.exe'), 'mock-exe');
        const res = await service.validateSteamCmdPath(tempDir);
        expect(res.valid).toBe(true);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('returns valid: true for directory containing steamcmd.sh', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-sh-cmd-'));
      try {
        fs.writeFileSync(path.join(tempDir, 'steamcmd.sh'), 'mock-sh');
        const res = await service.validateSteamCmdPath(tempDir);
        expect(res.valid).toBe(true);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('returns valid: true for an executable file target', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-file-cmd-'));
      const exeFile = path.join(tempDir, 'steamcmd.exe');
      try {
        fs.writeFileSync(exeFile, 'mock-binary', { mode: 0o700 });
        try {
          fs.chmodSync(exeFile, 0o700);
        } catch {
          // Ignored on platforms without POSIX chmod
        }
        const res = await service.validateSteamCmdPath(exeFile);
        expect(res.valid).toBe(true);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('checks execution permissions on non-windows platforms and fails when X_OK is missing', async () => {
      // A POSIX path on a faked Linux host; the filesystem is stubbed so it holds on any runner.
      vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
      vi.spyOn(fsp, 'stat').mockResolvedValue({ isDirectory: () => false } as fs.Stats);
      // Only the execute check fails; an existence probe through access still works.
      vi.spyOn(fsp, 'access').mockImplementation((_target, mode) =>
        mode === fs.constants.X_OK
          ? Promise.reject(fsError('EACCES', 'permission denied'))
          : Promise.resolve(),
      );

      const res = await service.validateSteamCmdPath('/opt/steamcmd/steamcmd.sh');
      expect(res.valid).toBe(false);
      expect(res.errorCode).toBe('INVALID_STEAMCMD_PATH');
      expect(res.message).toContain('lacks execution permissions');
    });

    it('returns INVALID_STEAMCMD_PATH when the path cannot be inspected', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-stat-err-'));
      try {
        vi.spyOn(fsp, 'stat').mockRejectedValue(fsError('EIO', 'i/o error'));
        const res = await service.validateSteamCmdPath(tempDir);
        expect(res.valid).toBe(false);
        expect(res.errorCode).toBe('INVALID_STEAMCMD_PATH');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('validateStoragePath', () => {
    it('returns STORAGE_PATH_INVALID when lexical validation fails', async () => {
      const res = await service.validateStoragePath('../relative/storage');
      expect(res.valid).toBe(false);
      expect(res.errorCode).toBe('STORAGE_PATH_INVALID');
    });

    it('returns STORAGE_PATH_NOT_WRITABLE when root directory is not accessible', async () => {
      mockEverythingMissing();
      const res = await service.validateStoragePath(
        process.platform === 'win32' ? 'Z:\\missing\\vol' : '/inaccessible/root/vol',
      );
      expect(res.valid).toBe(false);
      expect(res.errorCode).toBe('STORAGE_PATH_NOT_WRITABLE');
      expect(res.message).toContain('Path root is not accessible');
    });

    it('probes the nearest existing ancestor when the path does not exist', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-missing-leaf-'));
      try {
        const write = vi.spyOn(fsp, 'writeFile');

        const res = await service.validateStoragePath(path.join(tempDir, 'missing', 'leaf'));

        expect(res.valid).toBe(true);
        expect(path.dirname(String(write.mock.calls[0][0]))).toBe(path.resolve(tempDir));
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('returns STORAGE_PATH_NOT_WRITABLE when the target is a file, not a directory', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-file-target-'));
      const file = path.join(tempDir, 'plain.txt');
      try {
        fs.writeFileSync(file, 'x');

        const res = await service.validateStoragePath(file);

        expect(res.valid).toBe(false);
        expect(res.errorCode).toBe('STORAGE_PATH_NOT_WRITABLE');
        expect(res.message).toContain('is not writable');
        expect(fs.readdirSync(tempDir)).toEqual(['plain.txt']);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'returns STORAGE_PATH_NOT_WRITABLE for a read-only directory',
      async () => {
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-read-only-'));
        try {
          fs.chmodSync(tempDir, 0o500);

          const res = await service.validateStoragePath(tempDir);

          expect(res.valid).toBe(false);
          expect(res.errorCode).toBe('STORAGE_PATH_NOT_WRITABLE');
        } finally {
          fs.chmodSync(tempDir, 0o700);
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      },
    );

    it('returns STORAGE_PATH_NOT_WRITABLE when probe write fails', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-write-fail-'));
      try {
        vi.spyOn(fsp, 'writeFile').mockRejectedValue(fsError('EROFS', 'read-only file system'));

        const res = await service.validateStoragePath(tempDir);
        expect(res.valid).toBe(false);
        expect(res.errorCode).toBe('STORAGE_PATH_NOT_WRITABLE');
        expect(res.message).toContain('is not writable');
        expect(res.message).toContain('EROFS');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('creates the write probe exclusively and readable by the owner only, then removes it', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-probe-mode-'));
      try {
        const write = vi.spyOn(fsp, 'writeFile');

        await service.validateStoragePath(tempDir);

        expect(write).toHaveBeenCalledTimes(1);
        expect(write.mock.calls[0][2]).toEqual({ flag: 'wx', mode: 0o600 });
        expect(fs.readdirSync(tempDir)).toEqual([]);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('returns INSUFFICIENT_STORAGE_SPACE when free space is under 1 GB (GUARD-01)', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-space-fail-'));
      try {
        vi.spyOn(service, 'getAvailableDiskSpace').mockResolvedValue(500 * 1024 * 1024); // 500 MB

        const res = await service.validateStoragePath(tempDir);
        expect(res.valid).toBe(false);
        expect(res.errorCode).toBe('INSUFFICIENT_STORAGE_SPACE');
        expect(res.freeBytes).toBe(500 * 1024 * 1024);
        expect(res.message).toContain('min 1GB required');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('is valid and reports no freeBytes when free space cannot be measured', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-space-unknown-'));
      try {
        vi.spyOn(service, 'getAvailableDiskSpace').mockResolvedValue(undefined);

        const res = await service.validateStoragePath(tempDir);
        expect(res.valid).toBe(true);
        expect(res.freeBytes).toBeUndefined();
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('is valid and skips the space check when statfs fails (R6)', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-statfs-fail-'));
      try {
        vi.spyOn(fsp, 'statfs').mockRejectedValue(fsError('EACCES', 'permission denied'));

        const res = await service.validateStoragePath(tempDir);

        expect(res.valid).toBe(true);
        expect(res.errorCode).toBeUndefined();
        expect(res.freeBytes).toBeUndefined();
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('returns valid: true and freeBytes for writable path with sufficient disk space', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-space-ok-'));
      try {
        vi.spyOn(service, 'getAvailableDiskSpace').mockResolvedValue(50 * 1024 * 1024 * 1024); // 50 GB

        const res = await service.validateStoragePath(tempDir);
        expect(res.valid).toBe(true);
        expect(res.freeBytes).toBe(50 * 1024 * 1024 * 1024);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('getAvailableDiskSpace', () => {
    it('returns calculated free bytes from statfs when available', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-space-calc-'));
      try {
        vi.spyOn(fsp, 'statfs').mockResolvedValue({
          bavail: 10_000_000n,
          bsize: 4096n,
        } as unknown as fs.StatFs);

        const freeBytes = await service.getAvailableDiskSpace(tempDir);
        expect(freeBytes).toBe(40_960_000_000);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('resolves parent directory when target path does not exist', async () => {
      const tempParent = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-space-parent-'));
      const nonExistentChild = path.join(tempParent, 'missing', 'child', 'path');
      try {
        const statfs = vi.spyOn(fsp, 'statfs').mockResolvedValue({
          bavail: 5_000_000n,
          bsize: 4096n,
        } as unknown as fs.StatFs);

        const freeBytes = await service.getAvailableDiskSpace(nonExistentChild);
        expect(freeBytes).toBe(20_480_000_000);
        expect(statfs).toHaveBeenCalledWith(path.resolve(tempParent));
      } finally {
        fs.rmSync(tempParent, { recursive: true, force: true });
      }
    });

    it.each([
      ['an unset', null],
      ['an empty', ''],
    ] as const)(
      'returns undefined for %s path and never measures the working directory volume (AC-10)',
      async (_name, target) => {
        const statfs = vi.spyOn(fsp, 'statfs').mockResolvedValue({
          bavail: 1n,
          bsize: 1n,
        } as unknown as fs.StatFs);

        expect(await service.getAvailableDiskSpace(target)).toBeUndefined();
        expect(statfs).not.toHaveBeenCalled();
      },
    );

    it('returns undefined when statfs rejects', async () => {
      vi.spyOn(fsp, 'statfs').mockRejectedValue(new Error('statfs failed'));

      const freeBytes = await service.getAvailableDiskSpace(os.tmpdir());
      expect(freeBytes).toBeUndefined();
    });

    it('returns undefined when statfs is undefined', async () => {
      const orig = fsp.statfs;
      try {
        // @ts-expect-error testing undefined statfs
        fsp.statfs = undefined;
        const freeBytes = await service.getAvailableDiskSpace(os.tmpdir());
        expect(freeBytes).toBeUndefined();
      } finally {
        fsp.statfs = orig;
      }
    });
  });

  describe('getVolumeCapacity (REQ-13)', () => {
    it('returns null if targetPath is empty or undefined', async () => {
      expect(await service.getVolumeCapacity('')).toBeNull();
      expect(await service.getVolumeCapacity(null)).toBeNull();
      // @ts-expect-error testing falsy input
      expect(await service.getVolumeCapacity(undefined)).toBeNull();
    });

    it('returns totalBytes and freeBytes for an existing directory', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-capacity-test-'));
      try {
        vi.spyOn(fsp, 'statfs').mockResolvedValue({
          blocks: 100_000_000n,
          bavail: 25_000_000n,
          bsize: 4096n,
        } as unknown as fs.StatFs);

        const capacity = await service.getVolumeCapacity(tempDir);
        expect(capacity).not.toBeNull();
        expect(capacity?.totalBytes).toBe(409_600_000_000); // 100M * 4096
        expect(capacity?.freeBytes).toBe(102_400_000_000); // 25M * 4096
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('resolves parent directory when path does not yet exist', async () => {
      const tempParent = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-parent-test-'));
      const nonExistentChild = path.join(tempParent, 'nested', 'deep', 'workshop');

      try {
        const statfsSpy = vi.spyOn(fsp, 'statfs').mockResolvedValue({
          blocks: 50_000_000n,
          bavail: 10_000_000n,
          bsize: 4096n,
        } as unknown as fs.StatFs);

        const capacity = await service.getVolumeCapacity(nonExistentChild);

        expect(capacity).not.toBeNull();
        expect(capacity?.totalBytes).toBe(204_800_000_000);
        expect(capacity?.freeBytes).toBe(40_960_000_000);
        expect(statfsSpy).toHaveBeenCalledWith(path.resolve(tempParent));
      } finally {
        fs.rmSync(tempParent, { recursive: true, force: true });
      }
    });

    it('returns null when statfs rejects', async () => {
      vi.spyOn(fsp, 'statfs').mockRejectedValue(fsError('EACCES', 'permission denied'));

      const capacity = await service.getVolumeCapacity(os.tmpdir());
      expect(capacity).toBeNull();
    });

    it('returns null when statfs is not available in environment', async () => {
      const originalStatfs = fsp.statfs;
      try {
        // @ts-expect-error simulating environment where statfs is undefined
        fsp.statfs = undefined;
        const capacity = await service.getVolumeCapacity(os.tmpdir());
        expect(capacity).toBeNull();
      } finally {
        fsp.statfs = originalStatfs;
      }
    });
  });

  describe('singleton export', () => {
    it('exports singleton steamPathService instance', () => {
      expect(steamPathService).toBeInstanceOf(SteamPathService);
    });
  });
});
