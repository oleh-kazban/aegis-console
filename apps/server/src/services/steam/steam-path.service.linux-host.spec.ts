import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SteamPathService } from './steam-path.service';

// Captured before any spy: on Linux `path === path.posix`, so spying `path.*` and calling `path.posix.*` would recurse.
const realPosix = {
  resolve: path.posix.resolve.bind(path.posix),
  dirname: path.posix.dirname.bind(path.posix),
  join: path.posix.join.bind(path.posix),
};

const CWD = '/srv/aegis';
const FOREIGN_PATHS = ['C:\\dayz', 'C:/dayz', '\\\\srv\\share'];

describe('SteamPathService on a Linux host', () => {
  const service = new SteamPathService();
  let io: string[];

  beforeEach(() => {
    io = [];
    // Fake a Linux host: posix path functions, platform, cwd. Works on Windows and Linux runners.
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    vi.spyOn(process, 'cwd').mockReturnValue(CWD);
    vi.spyOn(path, 'resolve').mockImplementation((...a: string[]) => realPosix.resolve(...a));
    vi.spyOn(path, 'dirname').mockImplementation((p: string) => realPosix.dirname(p));
    vi.spyOn(path, 'join').mockImplementation((...a: string[]) => realPosix.join(...a));
    vi.spyOn(fs.promises, 'access').mockImplementation(async p => {
      if (!['/', '/srv', CWD, '/opt'].includes(String(p))) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
    });
    vi.spyOn(fs.promises, 'writeFile').mockImplementation(async p => {
      io.push(`writeFile ${String(p)}`);
    });
    vi.spyOn(fs.promises, 'unlink').mockResolvedValue();
    vi.spyOn(fs.promises, 'stat').mockImplementation((async (p: string) => {
      io.push(`stat ${String(p)}`);
      return { isDirectory: () => false };
    }) as never);
    vi.spyOn(fs.promises, 'statfs').mockImplementation((async (p: string) => {
      io.push(`statfs ${String(p)}`);
      return { bavail: 1e7, bsize: 4096, blocks: 2e7 };
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('validateStoragePath (AC-1)', () => {
    it.each(FOREIGN_PATHS)(
      'rejects the Windows-style path %s as STORAGE_PATH_INVALID naming the host, with no probe or statfs',
      async foreign => {
        const result = await service.validateStoragePath(foreign);

        expect(result).toMatchObject({ valid: false, errorCode: 'STORAGE_PATH_INVALID' });
        expect(result.message).toMatch(/linux/i);
        expect(io).toEqual([]);
      },
    );
  });

  describe('accepted and rejected paths (AC-3)', () => {
    it('accepts a POSIX absolute storage path and probes it', async () => {
      const result = await service.validateStoragePath('/opt/dayz');

      expect(result.valid).toBe(true);
      expect(io.some(e => e.startsWith('writeFile /opt/'))).toBe(true);
      expect(io).toContain('statfs /opt');
    });

    it.each(['relative/x', './x', 'dayz'])(
      'rejects the relative path %s on Linux without filesystem access',
      async rel => {
        const result = await service.validateStoragePath(rel);

        expect(result).toMatchObject({ valid: false, errorCode: 'STORAGE_PATH_INVALID' });
        expect(io).toEqual([]);
      },
    );

    it.each(['C:\\dayz', 'C:/dayz', '\\\\srv\\share', '\\\\srv\\share\\dayz'])(
      'accepts the drive or UNC path %s lexically on a Windows host',
      p => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');

        expect(service.validateLexicalPath(p).valid).toBe(true);
      },
    );

    it.each(['relative\\x', 'x', '.\\x'])('rejects the relative path %s on a Windows host', p => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');

      expect(service.validateLexicalPath(p).valid).toBe(false);
    });

    it('names macOS for a darwin host', () => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
      const res = service.validateLexicalPath('C:\\dayz');

      expect(res.valid).toBe(false);
      expect(res.message).toMatch(/macos/i);
    });

    it('falls back to naming Linux for another platform value', () => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue('freebsd');
      const res = service.validateLexicalPath('C:\\dayz');

      expect(res.valid).toBe(false);
      expect(res.message).toMatch(/linux/i);
    });

    it('names Windows when a relative path is rejected on a Windows host', () => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
      const res = service.validateLexicalPath('relative\\x');

      expect(res.message).toMatch(/windows/i);
    });
  });

  describe('surrounding whitespace (SR-1)', () => {
    it.each([' /opt/dayz-x', '/opt/dayz-x ', '  /opt/dayz-x  '])(
      'probes and reads space of /opt, not the working directory, for %j',
      async padded => {
        const result = await service.validateStoragePath(padded);

        expect(result.valid).toBe(true);
        expect(io.some(e => e.startsWith('writeFile /opt/.dsm_probe_'))).toBe(true);
        expect(io).toContain('statfs /opt');
        expect(io.some(e => e.includes(CWD))).toBe(false);
      },
    );

    it.each([' C:\\dayz', 'C:\\dayz ', ' \\\\srv\\share'])(
      'rejects the padded Windows-style storage path %j with an empty I/O log',
      async padded => {
        const result = await service.validateStoragePath(padded);

        expect(result).toMatchObject({ valid: false, errorCode: 'STORAGE_PATH_INVALID' });
        expect(io).toEqual([]);
      },
    );

    it.each([' C:\\dayz', 'C:\\dayz '])(
      'rejects the padded Windows-style SteamCMD path %j with an empty I/O log',
      async padded => {
        const result = await service.validateSteamCmdPath(padded);

        expect(result).toMatchObject({ valid: false, errorCode: 'STORAGE_PATH_INVALID' });
        expect(io).toEqual([]);
      },
    );

    it('inspects the trimmed POSIX SteamCMD path, not one under the working directory', async () => {
      const result = await service.validateSteamCmdPath(' /opt/steamcmd.sh');

      expect(result.errorCode).toBe('INVALID_STEAMCMD_PATH');
      expect(result.message).toContain("'/opt/steamcmd.sh'");
      expect(result.message).not.toContain(CWD);
    });
  });

  describe('disk space of a foreign or padded path (SR-2)', () => {
    it.each(['C:\\dayz', '\\\\srv\\share', ' /opt/dayz-x'])(
      'reports unknown space and capacity for %j without calling statfs',
      async p => {
        expect(await service.getAvailableDiskSpace(p)).toBeUndefined();
        expect(await service.getVolumeCapacity(p)).toBeNull();
        expect(io).toEqual([]);
      },
    );

    it('still reports space and capacity for a host-absolute path', async () => {
      expect(await service.getAvailableDiskSpace('/opt/dayz-x')).toBe(1e7 * 4096);
      expect(await service.getVolumeCapacity('/opt/dayz-x')).toEqual({
        totalBytes: 2e7 * 4096,
        freeBytes: 1e7 * 4096,
      });
    });
  });

  describe('validateSteamCmdPath (AC-2)', () => {
    it.each(FOREIGN_PATHS)(
      'rejects the Windows-style SteamCMD path %s naming the host, without touching the filesystem',
      async foreign => {
        const result = await service.validateSteamCmdPath(foreign);

        expect(result).toMatchObject({ valid: false, errorCode: 'STORAGE_PATH_INVALID' });
        expect(result.message).toMatch(/linux/i);
        expect(io).toEqual([]);
      },
    );
  });
});
