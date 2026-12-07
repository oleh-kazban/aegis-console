import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SERVER_FS_CHECK_STATUS,
  SERVER_FS_ISSUE_SEVERITY,
  SERVER_FS_PATH_TARGET,
} from '@aegis/api-contracts';

import {
  findFirstValidMissionTemplate,
  type InspectServerPathsInput,
  ServerFsInspectorService,
  serverFsInspectorService,
} from './server-fs-inspector.service';

const TEST_SERVER_ID = '11111111-1111-4111-a111-111111111111';
const SYMLINK_DIR_TYPE: fs.symlink.Type = process.platform === 'win32' ? 'junction' : 'dir';

interface DayzHostFixture {
  root: string;
  installDir: string;
  profileDir: string;
  battleyeDir: string;
  mpmissionsDir: string;
  executablePath: string;
  createMission: (name: string, options?: { init?: boolean; db?: boolean }) => string;
}

describe('ServerFsInspectorService (apps/server/src/services/server)', () => {
  const createdRoots: string[] = [];
  const originalPlatform = process.platform;
  let service: ServerFsInspectorService;

  const createTempRoot = (prefix = 'dsm-fs-inspector-'): string => {
    const raw = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    const real = fs.realpathSync(raw);
    createdRoots.push(real);
    return real;
  };

  const createExecutableFile = (installDir: string, platform: NodeJS.Platform): string => {
    const exeName = platform === 'win32' ? 'DayZServer_x64.exe' : 'DayZServer';
    const exePath = path.join(installDir, exeName);
    fs.writeFileSync(exePath, 'dayz-server-binary');
    if (platform !== 'win32') {
      fs.chmodSync(exePath, 0o700);
    }
    return exePath;
  };

  const createValidDayzFixture = (options?: {
    withExe?: boolean;
    withBattlEye?: boolean;
    withMpmissions?: boolean;
  }): DayzHostFixture => {
    const root = createTempRoot();
    const installDir = path.join(root, 'DayZServer');
    const profileDir = path.join(installDir, 'profiles');
    const battleyeDir = path.join(profileDir, 'BattlEye');
    const mpmissionsDir = path.join(installDir, 'mpmissions');

    fs.mkdirSync(profileDir, { recursive: true });
    if (options?.withBattlEye ?? true) {
      fs.mkdirSync(battleyeDir, { recursive: true });
    }
    if (options?.withMpmissions ?? true) {
      fs.mkdirSync(mpmissionsDir, { recursive: true });
    }

    const expectedExeName = process.platform === 'win32' ? 'DayZServer_x64.exe' : 'DayZServer';
    const executablePath =
      (options?.withExe ?? true)
        ? createExecutableFile(installDir, process.platform)
        : path.join(installDir, expectedExeName);

    const createMission = (name: string, missionOpts?: { init?: boolean; db?: boolean }) => {
      const missionDir = path.join(mpmissionsDir, name);
      fs.mkdirSync(missionDir, { recursive: true });
      if (missionOpts?.init ?? true) {
        fs.writeFileSync(path.join(missionDir, 'init.c'), 'void main() {}');
      }
      if (missionOpts?.db ?? true) {
        fs.mkdirSync(path.join(missionDir, 'db'), { recursive: true });
      }
      return missionDir;
    };

    return {
      root,
      installDir,
      profileDir,
      battleyeDir,
      mpmissionsDir,
      executablePath,
      createMission,
    };
  };

  // Reads process.platform at call time so withMockedPlatform picks the intended platform; an explicit `platform` wins.
  const inspectHost = (
    input: Omit<InspectServerPathsInput, 'platform'> & { platform?: NodeJS.Platform },
  ) => service.inspect({ platform: process.platform, ...input });

  const withMockedPlatform = <T>(platform: NodeJS.Platform, fn: () => T): T => {
    Object.defineProperty(process, 'platform', { value: platform, configurable: true });
    try {
      return fn();
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    }
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    service = new ServerFsInspectorService();
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    vi.restoreAllMocks();
    while (createdRoots.length > 0) {
      const dir = createdRoots.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('REQ-01: Installation Directory & Executable Verification', () => {
    it('validates an existing readable installPath with the host executable and zero issues', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('dayzOffline.chernarusplus');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(true);
      expect(result.serverId).toBe(TEST_SERVER_ID);
      expect(result.platform).toBe(process.platform);
      expect(result.issues).toEqual([]);
      expect(result.paths.installPath).toEqual({
        target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
        configuredPath: fixture.installDir,
        resolvedPath: fixture.installDir,
        status: SERVER_FS_CHECK_STATUS.VALID,
        exists: true,
        isDirectory: true,
        executablePath: fixture.executablePath,
        executablePresent: true,
        executableRunnable: true,
      });
    });

    it('rejects relative installPath and marks dependent relative paths as skipped', () => {
      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: 'relative/DayZServer',
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(false);
      expect(result.discoveredMissions).toEqual([]);
      expect(result.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(result.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
          severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
          code: 'INSTALL_PATH_NOT_ABSOLUTE',
        }),
      );
    });

    it('reports INSTALL_DIR_MISSING when installPath does not exist and INSTALL_DIR_NOT_READABLE when stat fails with EACCES/EPERM', () => {
      const root = createTempRoot();
      const missingDir = path.join(root, 'DoesNotExist');

      const missingRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: missingDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(missingRes.valid).toBe(false);
      expect(missingRes.paths.installPath.exists).toBe(false);
      expect(missingRes.paths.installPath.isDirectory).toBe(false);
      expect(missingRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
          code: 'INSTALL_DIR_MISSING',
          message: expect.stringContaining('does not exist'),
        }),
      );

      vi.spyOn(fs, 'statSync').mockImplementationOnce(() => {
        const err = new Error('EACCES: denied') as NodeJS.ErrnoException;
        err.code = 'EACCES';
        throw err;
      });

      const deniedRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: missingDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(deniedRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
          code: 'INSTALL_DIR_NOT_READABLE',
          message: expect.stringContaining('Permission denied inspecting'),
        }),
      );
    });

    it('reports INSTALL_PATH_NOT_DIRECTORY when installPath points to a file', () => {
      const root = createTempRoot();
      const filePath = path.join(root, 'not-a-dir.txt');
      fs.writeFileSync(filePath, 'plain-file');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: filePath,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(false);
      expect(result.paths.installPath.exists).toBe(true);
      expect(result.paths.installPath.isDirectory).toBe(false);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
          code: 'INSTALL_PATH_NOT_DIRECTORY',
        }),
      );
    });

    it('reports INSTALL_DIR_NOT_READABLE when installPath lacks read/traverse permissions and handles realpath fallback', () => {
      const fixture = createValidDayzFixture();
      vi.spyOn(fs, 'realpathSync').mockImplementation(() => {
        throw new Error('EIO');
      });
      vi.spyOn(fs, 'accessSync').mockImplementationOnce(() => {
        throw new Error('EACCES');
      });

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(false);
      expect(result.paths.installPath.exists).toBe(true);
      expect(result.paths.installPath.isDirectory).toBe(true);
      expect(result.paths.installPath.resolvedPath).toBe(fixture.installDir);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
          code: 'INSTALL_DIR_NOT_READABLE',
          message: expect.stringContaining('lacks read or traverse permissions'),
        }),
      );
    });

    it('reports EXECUTABLE_MISSING when DayZ executable is absent while still discovering missions', () => {
      const fixture = createValidDayzFixture({ withExe: false });
      fixture.createMission('dayzOffline.chernarusplus');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(false);
      expect(result.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(result.paths.installPath.executablePresent).toBe(false);
      expect(result.paths.installPath.executableRunnable).toBe(false);
      expect(result.discoveredMissions).toHaveLength(1);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
          code: 'EXECUTABLE_MISSING',
        }),
      );
    });

    it('reports EXECUTABLE_NOT_FILE when DayZ executable path is a directory', () => {
      const fixture = createValidDayzFixture({ withExe: false });
      fixture.createMission('dayzOffline.chernarusplus');
      fs.mkdirSync(fixture.executablePath);

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(false);
      expect(result.paths.installPath.executablePresent).toBe(false);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
          code: 'EXECUTABLE_NOT_FILE',
        }),
      );
    });
  });

  describe('Cross-Platform Simulation (Windows & POSIX Linux Branches)', () => {
    it('enforces X_OK execution permission on Linux DayZServer binary', () => {
      const linuxInstall = '/opt/dayz';
      const linuxProfile = '/opt/dayz/profiles';
      const linuxBattlEye = '/opt/dayz/profiles/BattlEye';
      const linuxMissions = '/opt/dayz/mpmissions';
      const linuxMission = '/opt/dayz/mpmissions/dayzOffline.chernarusplus';
      const linuxExe = '/opt/dayz/DayZServer';

      const dirStat = { isDirectory: () => true, isFile: () => false } as fs.Stats;
      const fileStat = { isDirectory: () => false, isFile: () => true } as fs.Stats;

      withMockedPlatform('linux', () => {
        vi.spyOn(fs, 'statSync').mockImplementation(target => {
          const s = String(target);
          if (s === linuxExe || s === `${linuxMission}/init.c`) return fileStat;
          if (
            s === linuxInstall ||
            s === linuxProfile ||
            s === linuxBattlEye ||
            s === linuxMissions ||
            s === linuxMission ||
            s === `${linuxMission}/db`
          ) {
            return dirStat;
          }
          throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        });
        vi.spyOn(fs, 'realpathSync').mockImplementation(target => String(target));
        vi.spyOn(fs, 'readdirSync').mockReturnValue([] as unknown as fs.Dirent[]);
        vi.spyOn(fs, 'openSync').mockReturnValue(42);
        vi.spyOn(fs, 'closeSync').mockImplementation(() => undefined);
        vi.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);

        // 1. Pass when X_OK succeeds
        const accessPass = vi.spyOn(fs, 'accessSync').mockImplementation(() => undefined);
        const passRes = inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: linuxInstall,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
        });

        expect(passRes.valid).toBe(true);
        expect(passRes.platform).toBe('linux');
        expect(passRes.paths.installPath.executablePath).toBe(linuxExe);
        expect(passRes.paths.installPath.executableRunnable).toBe(true);
        expect(accessPass).toHaveBeenCalledWith(
          linuxInstall,
          fs.constants.R_OK | fs.constants.X_OK,
        );
        expect(accessPass).toHaveBeenCalledWith(linuxExe, fs.constants.X_OK);

        // 2. Fail with EXECUTABLE_NOT_EXECUTABLE when X_OK throws on DayZServer
        vi.spyOn(fs, 'accessSync').mockImplementation((target, mode) => {
          if (String(target) === linuxExe && mode === fs.constants.X_OK) {
            throw new Error('EACCES');
          }
        });

        const failRes = inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: linuxInstall,
          profilePath: 'profiles',
          missionPath: 'dayzOffline.chernarusplus',
        });

        expect(failRes.valid).toBe(false);
        expect(failRes.paths.installPath.executablePresent).toBe(true);
        expect(failRes.paths.installPath.executableRunnable).toBe(false);
        expect(failRes.issues).toContainEqual(
          expect.objectContaining({
            target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
            code: 'EXECUTABLE_NOT_EXECUTABLE',
            path: linuxExe,
          }),
        );
      });
    });

    it('rejects Windows drive prefixes with PATH_PLATFORM_MISMATCH on non-Windows platforms', () => {
      const statSpy = vi.spyOn(fs, 'statSync');

      const result = withMockedPlatform('linux', () =>
        inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: 'C:\\DayZServer',
          profilePath: 'D:\\Profiles',
          missionPath: 'E:\\Missions\\custom',
        }),
      );

      expect(statSpy).not.toHaveBeenCalled();
      expect(result.valid).toBe(false);
      expect(result.issues.map(i => i.code)).toEqual([
        'PATH_PLATFORM_MISMATCH',
        'PATH_PLATFORM_MISMATCH',
        'PATH_PLATFORM_MISMATCH',
      ]);
    });

    it('validates Windows executable and case-insensitive containment on win32 platform', () => {
      const winInstall = 'C:\\DayZServer';
      const winExe = 'C:\\DayZServer\\DayZServer_x64.exe';
      const winProfile = 'C:\\DayZServer\\profiles';
      const winBattlEye = 'C:\\DayZServer\\profiles\\BattlEye';
      const winMissions = 'C:\\DayZServer\\mpmissions';
      const winMission = 'C:\\DayZServer\\mpmissions\\dayzOffline.chernarusplus';

      const dirStat = { isDirectory: () => true, isFile: () => false } as fs.Stats;
      const fileStat = { isDirectory: () => false, isFile: () => true } as fs.Stats;

      withMockedPlatform('win32', () => {
        vi.spyOn(fs, 'statSync').mockImplementation(target => {
          const s = String(target).toLowerCase();
          if (s === winExe.toLowerCase() || s === `${winMission}\\init.c`.toLowerCase()) {
            return fileStat;
          }
          if (
            s === winInstall.toLowerCase() ||
            s === winProfile.toLowerCase() ||
            s === winBattlEye.toLowerCase() ||
            s === winMissions.toLowerCase() ||
            s === winMission.toLowerCase() ||
            s === `${winMission}\\db`.toLowerCase()
          ) {
            return dirStat;
          }
          throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        });
        // Mixed case realpath exercises case-insensitive win32 containment
        vi.spyOn(fs, 'realpathSync').mockImplementation(target =>
          String(target).replace('C:\\DayZServer', 'c:\\dayzserver'),
        );
        vi.spyOn(fs, 'accessSync').mockImplementation(() => undefined);
        vi.spyOn(fs, 'readdirSync').mockReturnValue([] as unknown as fs.Dirent[]);
        vi.spyOn(fs, 'openSync').mockReturnValue(7);
        vi.spyOn(fs, 'closeSync').mockImplementation(() => undefined);
        vi.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);

        const result = inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: winInstall,
          profilePath: 'profiles',
          missionPath: 'mpmissions\\dayzOffline.chernarusplus',
        });

        expect(result.valid).toBe(true);
        expect(result.platform).toBe('win32');
        expect(result.paths.installPath.executablePath).toBe('c:\\dayzserver\\DayZServer_x64.exe');
        expect(result.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.VALID);
      });
    });

    it('rejects cross-drive symlink escapes on win32 where path.relative yields an absolute path', () => {
      const winInstall = 'C:\\DayZServer';
      const winMissions = 'C:\\DayZServer\\mpmissions';
      const winMission = 'C:\\DayZServer\\mpmissions\\escaped';

      const dirStat = { isDirectory: () => true, isFile: () => false } as fs.Stats;
      const fileStat = { isDirectory: () => false, isFile: () => true } as fs.Stats;

      withMockedPlatform('win32', () => {
        vi.spyOn(fs, 'statSync').mockImplementation(target => {
          const s = String(target);
          if (s === 'C:\\DayZServer\\DayZServer_x64.exe') return fileStat;
          if (s === winInstall || s === winMissions || s === winMission) return dirStat;
          throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        });
        vi.spyOn(fs, 'realpathSync').mockImplementation(target => {
          const s = String(target);
          if (s === winMission) return 'D:\\ExternalVolume\\secretMission';
          return s;
        });
        vi.spyOn(fs, 'accessSync').mockImplementation(() => undefined);
        vi.spyOn(fs, 'readdirSync').mockReturnValue([] as unknown as fs.Dirent[]);

        const result = inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: winInstall,
          profilePath: 'profiles',
          missionPath: 'escaped',
        });

        expect(result.valid).toBe(false);
        expect(result.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
        expect(result.issues).toContainEqual(
          expect.objectContaining({
            target: SERVER_FS_PATH_TARGET.MISSION_PATH,
            code: 'MISSION_SYMLINK_ESCAPE',
            path: 'D:\\ExternalVolume\\secretMission',
          }),
        );
      });
    });
  });

  describe('GUARD-01: Lexical Path Validation Ahead of Filesystem Syscalls', () => {
    it.each([
      { label: 'empty string', badPath: '' },
      { label: 'whitespace-only string', badPath: '   ' },
      { label: 'non-string runtime value', badPath: null as unknown as string },
    ])(
      'rejects installPath and profilePath lexical violation ($label) without syscalls while skipping optional missionPath',
      ({ badPath }) => {
        const statSpy = vi.spyOn(fs, 'statSync');
        const readdirSpy = vi.spyOn(fs, 'readdirSync');
        const openSpy = vi.spyOn(fs, 'openSync');

        const result = inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: badPath,
          profilePath: badPath,
          missionPath: badPath,
        });

        expect(statSpy).not.toHaveBeenCalled();
        expect(readdirSpy).not.toHaveBeenCalled();
        expect(openSpy).not.toHaveBeenCalled();

        expect(result.valid).toBe(false);
        expect(result.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
        expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
        expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
        expect(result.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
        expect(result.discoveredMissions).toEqual([]);
        expect(result.issues.map(i => i.code)).toEqual([
          'PATH_LEXICAL_INVALID',
          'PATH_LEXICAL_INVALID',
        ]);
      },
    );

    it.each([
      { label: 'path exceeding 512 characters', badPath: `/${'a'.repeat(512)}` },
      { label: 'null byte', badPath: '/opt/dayz\0evil' },
      { label: 'parent directory traversal', badPath: '/opt/dayz/../etc/passwd' },
      { label: 'invalid filesystem char <', badPath: '/opt/dayz/<bad>' },
      { label: 'invalid filesystem char *', badPath: '/opt/dayz/wild*card' },
      { label: 'ASCII control char', badPath: '/opt/dayz/\nnewline' },
      { label: 'leading colon', badPath: ':invalid' },
      { label: 'non-alpha drive prefix', badPath: '1:\\DayZServer' },
      { label: 'extra colon in path', badPath: '/opt/dayz:stream' },
    ])(
      'rejects lexical violation ($label) without issuing fs.statSync, readdirSync, or openSync',
      ({ badPath }) => {
        const statSpy = vi.spyOn(fs, 'statSync');
        const readdirSpy = vi.spyOn(fs, 'readdirSync');
        const openSpy = vi.spyOn(fs, 'openSync');

        const result = inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: badPath,
          profilePath: badPath,
          missionPath: badPath,
        });

        expect(statSpy).not.toHaveBeenCalled();
        expect(readdirSpy).not.toHaveBeenCalled();
        expect(openSpy).not.toHaveBeenCalled();

        expect(result.valid).toBe(false);
        expect(result.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
        expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
        expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
        expect(result.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
        expect(result.discoveredMissions).toEqual([]);
        expect(result.issues.map(i => i.code)).toEqual([
          'PATH_LEXICAL_INVALID',
          'PATH_LEXICAL_INVALID',
          'PATH_LEXICAL_INVALID',
        ]);
      },
    );

    it.each([
      { label: 'drive-relative subpath', badPath: 'C:profiles' },
      { label: 'bare drive prefix without separator', badPath: 'C:' },
    ])(
      'rejects Windows drive-relative $label ($badPath) on win32 without invoking fs syscalls',
      ({ badPath }) => {
        withMockedPlatform('win32', () => {
          const statSpy = vi.spyOn(fs, 'statSync');
          const readdirSpy = vi.spyOn(fs, 'readdirSync');
          const openSpy = vi.spyOn(fs, 'openSync');

          const result = inspectHost({
            serverId: TEST_SERVER_ID,
            installPath: badPath,
            profilePath: badPath,
            missionPath: badPath,
          });

          expect(statSpy).not.toHaveBeenCalled();
          expect(readdirSpy).not.toHaveBeenCalled();
          expect(openSpy).not.toHaveBeenCalled();

          expect(result.valid).toBe(false);
          expect(result.platform).toBe('win32');
          expect(result.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
          expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
          expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
          expect(result.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
          expect(result.discoveredMissions).toEqual([]);
          expect(result.issues.map(i => i.code)).toEqual([
            'PATH_LEXICAL_INVALID',
            'PATH_LEXICAL_INVALID',
            'PATH_LEXICAL_INVALID',
          ]);
        });
      },
    );
  });

  describe('Option B: Strictly Relative profilePath & missionPath Enforcement', () => {
    it.each([
      {
        platform: 'win32' as const,
        label: 'Windows drive-letter paths',
        profilePath: 'D:\\Profiles',
        missionPath: 'D:\\Missions\\custom',
      },
      {
        platform: 'win32' as const,
        label: 'leading backslash paths on Windows',
        profilePath: '\\profiles',
        missionPath: '\\mpmissions\\dayzOffline.chernarusplus',
      },
      {
        platform: 'win32' as const,
        label: 'leading forward-slash paths on Windows',
        profilePath: '/profiles',
        missionPath: '/mpmissions/dayzOffline.chernarusplus',
      },
      {
        platform: 'linux' as const,
        label: 'POSIX absolute paths on Linux',
        profilePath: '/var/dayz/profiles',
        missionPath: '/opt/dayz/mpmissions/dayzOffline.chernarusplus',
      },
      {
        platform: 'linux' as const,
        label: 'leading backslash paths on Linux',
        profilePath: '\\profiles',
        missionPath: '\\mpmissions\\custom',
      },
    ])(
      'rejects $label ($profilePath / $missionPath) with PROFILE_PATH_NOT_RELATIVE & MISSION_PATH_NOT_RELATIVE ahead of fs syscalls',
      ({ platform, profilePath, missionPath }) => {
        withMockedPlatform(platform, () => {
          const statSpy = vi.spyOn(fs, 'statSync');
          const readdirSpy = vi.spyOn(fs, 'readdirSync');
          const openSpy = vi.spyOn(fs, 'openSync');

          const result = inspectHost({
            serverId: TEST_SERVER_ID,
            installPath: 'relative/DayZServer',
            profilePath,
            missionPath,
          });

          expect(statSpy).not.toHaveBeenCalled();
          expect(readdirSpy).not.toHaveBeenCalled();
          expect(openSpy).not.toHaveBeenCalled();

          expect(result.valid).toBe(false);
          expect(result.paths.profilePath).toEqual({
            target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
            configuredPath: profilePath,
            resolvedPath: null,
            status: SERVER_FS_CHECK_STATUS.ERROR,
            exists: false,
            isDirectory: null,
            writable: null,
          });
          expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
          expect(result.paths.missionPath).toEqual({
            target: SERVER_FS_PATH_TARGET.MISSION_PATH,
            configuredPath: missionPath,
            resolvedPath: null,
            status: SERVER_FS_CHECK_STATUS.ERROR,
            exists: false,
            isDirectory: null,
            hasInitScript: null,
            hasEconomyDb: null,
          });
          expect(result.issues).toContainEqual(
            expect.objectContaining({
              target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
              severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
              code: 'PROFILE_PATH_NOT_RELATIVE',
            }),
          );
          expect(result.issues).toContainEqual(
            expect.objectContaining({
              target: SERVER_FS_PATH_TARGET.MISSION_PATH,
              severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
              code: 'MISSION_PATH_NOT_RELATIVE',
            }),
          );
        });
      },
    );

    it('discovers missions under valid installPath while rejecting absolute profilePath and missionPath without probing them on disk', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('dayzOffline.chernarusplus');

      const externalProfile = path.join(fixture.root, 'external-profiles');
      const externalMission = path.join(fixture.root, 'external-mission');
      const statSpy = vi.spyOn(fs, 'statSync');
      const openSpy = vi.spyOn(fs, 'openSync');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: externalProfile,
        missionPath: externalMission,
      });

      expect(result.valid).toBe(false);
      expect(result.discoveredMissions).toHaveLength(1);
      expect(result.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.VALID);
      expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(result.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(result.issues.map(i => i.code)).toEqual([
        'PROFILE_PATH_NOT_RELATIVE',
        'MISSION_PATH_NOT_RELATIVE',
      ]);
      expect(statSpy).not.toHaveBeenCalledWith(externalProfile);
      expect(statSpy).not.toHaveBeenCalledWith(externalMission);
      expect(openSpy).not.toHaveBeenCalled();
    });
  });

  describe('REQ-02 & GUARD-03: Auto-Discovery of Installed DayZ Missions', () => {
    it('discovers depth-1 mission directories sorted alphabetically and excludes files, hidden entries, and depth-2 dirs', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('dayzOffline.sakhal', { init: true, db: false });
      const chernarus = fixture.createMission('dayzOffline.chernarusplus', {
        init: true,
        db: true,
      });
      fixture.createMission('dayzOffline.enoch', { init: false, db: true });

      // Regular file, hidden directory, and depth-2 subdirectory must be excluded
      fs.writeFileSync(path.join(fixture.mpmissionsDir, 'readme.txt'), 'ignore me');
      fs.mkdirSync(path.join(fixture.mpmissionsDir, '.hiddenMission'));
      fs.mkdirSync(path.join(chernarus, 'nestedSubdir'));

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(true);
      expect(result.discoveredMissions).toEqual([
        {
          name: 'dayzOffline.chernarusplus',
          relativePath: 'mpmissions/dayzOffline.chernarusplus',
          resolvedPath: chernarus,
          hasInitScript: true,
          hasEconomyDb: true,
        },
        {
          name: 'dayzOffline.enoch',
          relativePath: 'mpmissions/dayzOffline.enoch',
          resolvedPath: path.join(fixture.mpmissionsDir, 'dayzOffline.enoch'),
          hasInitScript: false,
          hasEconomyDb: true,
        },
        {
          name: 'dayzOffline.sakhal',
          relativePath: 'mpmissions/dayzOffline.sakhal',
          resolvedPath: path.join(fixture.mpmissionsDir, 'dayzOffline.sakhal'),
          hasInitScript: true,
          hasEconomyDb: false,
        },
      ]);
    });

    it('resolves case-insensitive and identical mission name tiebreaks deterministically', () => {
      const fixture = createValidDayzFixture();
      const baseMpmissions = fixture.mpmissionsDir;

      const makeDirent = (name: string): fs.Dirent =>
        ({
          name,
          isDirectory: () => true,
          isSymbolicLink: () => false,
        }) as unknown as fs.Dirent;

      const originalStatSync = fs.statSync.bind(fs);
      const originalRealpathSync = fs.realpathSync.bind(fs);

      vi.spyOn(fs, 'readdirSync').mockReturnValueOnce([
        makeDirent('alpha'),
        makeDirent('Alpha'),
        makeDirent('Alpha'),
      ] as unknown as fs.Dirent[]);
      vi.spyOn(fs, 'realpathSync').mockImplementation(target => {
        const s = String(target);
        if (s.startsWith(baseMpmissions)) return s;
        return originalRealpathSync(target);
      });
      vi.spyOn(fs, 'statSync').mockImplementation(target => {
        const s = String(target);
        if (s === path.join(baseMpmissions, 'alpha') || s === path.join(baseMpmissions, 'Alpha')) {
          return { isDirectory: () => true, isFile: () => false } as fs.Stats;
        }
        if (s.endsWith('init.c')) {
          return { isDirectory: () => false, isFile: () => true } as fs.Stats;
        }
        if (s.endsWith('db')) {
          return { isDirectory: () => true, isFile: () => false } as fs.Stats;
        }
        return originalStatSync(target);
      });
      vi.spyOn(fs, 'accessSync').mockImplementation(() => undefined);

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: fixture.profileDir,
        missionPath: fixture.installDir,
      });

      expect(result.discoveredMissions.map(m => m.name)).toEqual(['alpha', 'Alpha', 'Alpha']);
    });

    it('emits non-blocking warning and empty array when mpmissions is missing, non-dir, unresolvable, or unreadable', () => {
      // 1. Missing mpmissions
      const missingFixture = createValidDayzFixture({ withMpmissions: false });
      const missingRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: missingFixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });
      expect(missingRes.discoveredMissions).toEqual([]);
      expect(missingRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
          code: 'MPMISSIONS_DIR_MISSING',
        }),
      );

      // 2. mpmissions is a regular file
      const fileFixture = createValidDayzFixture({ withMpmissions: false });
      fs.writeFileSync(fileFixture.mpmissionsDir, 'file-not-dir');
      const notDirRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fileFixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });
      expect(notDirRes.discoveredMissions).toEqual([]);
      expect(notDirRes.issues).toContainEqual(
        expect.objectContaining({
          severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
          code: 'MPMISSIONS_PATH_NOT_DIRECTORY',
        }),
      );

      // 3. mpmissions realpathSync fails
      const realpathFixture = createValidDayzFixture();
      const origRealpath = fs.realpathSync.bind(fs);
      vi.spyOn(fs, 'realpathSync').mockImplementation(target => {
        if (String(target) === realpathFixture.mpmissionsDir) {
          throw new Error('ELOOP');
        }
        return origRealpath(target);
      });
      const realpathFailRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: realpathFixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });
      expect(realpathFailRes.discoveredMissions).toEqual([]);
      expect(realpathFailRes.issues).toContainEqual(
        expect.objectContaining({
          code: 'MPMISSIONS_DIR_MISSING',
          message: expect.stringContaining("Unable to resolve 'mpmissions'"),
        }),
      );

      vi.restoreAllMocks();

      // 4. readdirSync throws EACCES
      const unreadableFixture = createValidDayzFixture();
      vi.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
        throw new Error('EACCES');
      });
      const readdirFailRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: unreadableFixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });
      expect(readdirFailRes.discoveredMissions).toEqual([]);
      expect(readdirFailRes.issues).toContainEqual(
        expect.objectContaining({
          code: 'MPMISSIONS_DIR_MISSING',
          message: expect.stringContaining("Unable to read 'mpmissions'"),
        }),
      );
    });

    it('excludes escaped symlinks, sibling-prefix symlinks, self-links, broken symlinks, non-dir symlink targets, and unreadable mission dirs', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('validMission');

      // Sibling-prefix dir (mpmissions-backup/escape) and external dir
      const siblingPrefixRoot = path.join(fixture.installDir, 'mpmissions-backup');
      const siblingMission = path.join(siblingPrefixRoot, 'siblingMission');
      const externalMission = path.join(fixture.root, 'externalMission');
      const brokenTarget = path.join(fixture.root, 'deletedTarget');
      const unreadableMission = fixture.createMission('unreadableMission');

      fs.mkdirSync(siblingMission, { recursive: true });
      fs.writeFileSync(path.join(siblingMission, 'init.c'), 'void main() {}');
      fs.mkdirSync(externalMission, { recursive: true });
      fs.writeFileSync(path.join(externalMission, 'init.c'), 'void main() {}');
      fs.mkdirSync(brokenTarget, { recursive: true });

      fs.symlinkSync(
        externalMission,
        path.join(fixture.mpmissionsDir, 'linkExternal'),
        SYMLINK_DIR_TYPE,
      );
      fs.symlinkSync(
        siblingMission,
        path.join(fixture.mpmissionsDir, 'linkSiblingPrefix'),
        SYMLINK_DIR_TYPE,
      );
      fs.symlinkSync(
        fixture.mpmissionsDir,
        path.join(fixture.mpmissionsDir, 'linkSelf'),
        SYMLINK_DIR_TYPE,
      );
      fs.symlinkSync(
        brokenTarget,
        path.join(fixture.mpmissionsDir, 'linkBroken'),
        SYMLINK_DIR_TYPE,
      );
      // Remove brokenTarget after creating link so realpathSync returns null
      fs.rmSync(brokenTarget, { recursive: true, force: true });

      // Symlink to a file inside mpmissions (simulated via statSync for cross-platform reliability without Win32 SeCreateSymbolicLinkPrivilege)
      const fileTarget = path.join(fixture.mpmissionsDir, 'plainTarget.txt');
      fs.writeFileSync(fileTarget, 'not-a-directory');
      const linkToFileDir = path.join(fixture.mpmissionsDir, 'linkToFile');
      fs.mkdirSync(linkToFileDir);

      const originalStatSync = fs.statSync.bind(fs);
      vi.spyOn(fs, 'statSync').mockImplementation(target => {
        if (String(target) === linkToFileDir) {
          return { isDirectory: () => false, isFile: () => true } as fs.Stats;
        }
        return originalStatSync(target);
      });

      const originalAccessSync = fs.accessSync.bind(fs);
      vi.spyOn(fs, 'accessSync').mockImplementation((target, mode) => {
        if (String(target) === unreadableMission) {
          throw new Error('EACCES');
        }
        return originalAccessSync(target, mode);
      });

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'validMission',
      });

      expect(result.discoveredMissions.map(m => m.name)).toEqual(['validMission']);
    });
  });

  describe('REQ-03 & GUARD-03: Mission Path Resolution and Artifact Validation', () => {
    it('resolves bare mission names, forward/backslash mpmissions relative paths, and custom relative subpaths inside installDir', () => {
      const fixture = createValidDayzFixture();
      const chernarus = fixture.createMission('dayzOffline.chernarusplus');

      const customMission = path.join(fixture.installDir, 'custom', 'mission');
      fs.mkdirSync(path.join(customMission, 'db'), { recursive: true });
      fs.writeFileSync(path.join(customMission, 'init.c'), 'void main() {}');

      // 1. Bare mission name
      const bareRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });
      expect(bareRes.valid).toBe(true);
      expect(bareRes.paths.missionPath.resolvedPath).toBe(chernarus);

      // 2. Windows backslash relative path
      const backslashRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions\\dayzOffline.chernarusplus',
      });
      expect(backslashRes.valid).toBe(true);
      expect(backslashRes.paths.missionPath.resolvedPath).toBe(chernarus);

      // 3. Custom forward-slash relative subpath inside installDir
      const customRelativeRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'custom/mission',
      });
      expect(customRelativeRes.valid).toBe(true);
      expect(customRelativeRes.paths.missionPath.resolvedPath).toBe(customMission);
      expect(customRelativeRes.paths.missionPath.hasInitScript).toBe(true);
      expect(customRelativeRes.paths.missionPath.hasEconomyDb).toBe(true);
    });

    it('validates warning vs error severity for missing db/ and missing init.c', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('noDbMission', { init: true, db: false });
      fixture.createMission('noInitMission', { init: false, db: true });

      // Missing db/ -> warning, valid: true
      const noDbRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'noDbMission',
      });
      expect(noDbRes.valid).toBe(true);
      expect(noDbRes.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.WARNING);
      expect(noDbRes.paths.missionPath.hasInitScript).toBe(true);
      expect(noDbRes.paths.missionPath.hasEconomyDb).toBe(false);
      expect(noDbRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
          code: 'MISSION_ECONOMY_DB_MISSING',
        }),
      );

      // Missing init.c -> error, valid: false
      const noInitRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'noInitMission',
      });
      expect(noInitRes.valid).toBe(false);
      expect(noInitRes.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(noInitRes.paths.missionPath.hasInitScript).toBe(false);
      expect(noInitRes.paths.missionPath.hasEconomyDb).toBe(true);
      expect(noInitRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
          code: 'MISSION_INIT_SCRIPT_MISSING',
        }),
      );
    });

    it('reports MISSION_DIR_MISSING, MISSION_PATH_NOT_DIRECTORY, unreadable mission dir, and MISSION_SYMLINK_ESCAPE', () => {
      const fixture = createValidDayzFixture();
      const fileMission = path.join(fixture.mpmissionsDir, 'fileMission');
      fs.writeFileSync(fileMission, 'not-a-dir');

      const externalMission = path.join(fixture.root, 'externalSecret');
      fs.mkdirSync(externalMission, { recursive: true });
      fs.writeFileSync(path.join(externalMission, 'init.c'), 'void main() {}');
      fs.symlinkSync(
        externalMission,
        path.join(fixture.mpmissionsDir, 'escapedMission'),
        SYMLINK_DIR_TYPE,
      );

      const unreadableMission = fixture.createMission('lockedMission');

      // 1. Missing mission dir
      const missingRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.nonexistent',
      });
      expect(missingRes.valid).toBe(false);
      expect(missingRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          code: 'MISSION_DIR_MISSING',
        }),
      );

      // 2. Mission path is a file
      const fileRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'fileMission',
      });
      expect(fileRes.valid).toBe(false);
      expect(fileRes.paths.missionPath.exists).toBe(true);
      expect(fileRes.paths.missionPath.isDirectory).toBe(false);
      expect(fileRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          code: 'MISSION_PATH_NOT_DIRECTORY',
        }),
      );

      // 3. Symlink escape (bare name under mpmissions/ and relative subpath under installDir)
      const escapeRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'escapedMission',
      });
      expect(escapeRes.valid).toBe(false);
      expect(escapeRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          code: 'MISSION_SYMLINK_ESCAPE',
        }),
      );

      // Self-reference '.' escapes allowEqual=false boundary
      const selfEscapeRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: '.',
      });
      expect(selfEscapeRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          code: 'MISSION_SYMLINK_ESCAPE',
        }),
      );

      // 4. Unreadable mission dir + realpath fallback
      const origRealpath = fs.realpathSync.bind(fs);
      vi.spyOn(fs, 'realpathSync').mockImplementation(target => {
        if (String(target) === unreadableMission) {
          throw new Error('EIO');
        }
        return origRealpath(target);
      });
      const origAccess = fs.accessSync.bind(fs);
      vi.spyOn(fs, 'accessSync').mockImplementation((target, mode) => {
        if (String(target) === unreadableMission) {
          throw new Error('EACCES');
        }
        return origAccess(target, mode);
      });

      const unreadableRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions/lockedMission',
      });
      expect(unreadableRes.valid).toBe(false);
      expect(unreadableRes.paths.missionPath.hasInitScript).toBeNull();
      expect(unreadableRes.paths.missionPath.hasEconomyDb).toBeNull();
      expect(unreadableRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          code: 'MISSION_DIR_MISSING',
          message: expect.stringContaining('lacks read or traverse permissions'),
        }),
      );
    });
  });

  describe('REQ-04 & GUARD-02: Profile & BattlEye Inspection and Write Probe Cleanup', () => {
    it('probes writable profile and BattlEye directories without modifying existing files or leaving .tmp probe residue', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('dayzOffline.chernarusplus');

      const existingProfileFile = path.join(fixture.profileDir, 'server.log');
      const existingBeFile = path.join(fixture.battleyeDir, 'beserver_x64.cfg');
      fs.writeFileSync(existingProfileFile, 'existing-log-content');
      fs.writeFileSync(existingBeFile, 'RConPassword secret');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(true);
      expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.VALID);
      expect(result.paths.profilePath.writable).toBe(true);
      expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.VALID);
      expect(result.paths.battleyePath.writable).toBe(true);

      expect(fs.readdirSync(fixture.profileDir).sort()).toEqual(['BattlEye', 'server.log']);
      expect(fs.readdirSync(fixture.battleyeDir)).toEqual(['beserver_x64.cfg']);
      expect(fs.readFileSync(existingProfileFile, 'utf8')).toBe('existing-log-content');
      expect(fs.readFileSync(existingBeFile, 'utf8')).toBe('RConPassword secret');
    });

    it('reports BATTLEYE_DIR_MISSING as non-blocking warning without creating BattlEye on disk', () => {
      const fixture = createValidDayzFixture({ withBattlEye: false });
      fixture.createMission('dayzOffline.chernarusplus');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(true);
      expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.VALID);
      expect(result.paths.battleyePath).toEqual({
        target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
        configuredPath: fixture.battleyeDir,
        resolvedPath: fixture.battleyeDir,
        status: SERVER_FS_CHECK_STATUS.WARNING,
        exists: false,
        isDirectory: false,
        writable: false,
      });
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
          severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
          code: 'BATTLEYE_DIR_MISSING',
        }),
      );
      expect(fs.existsSync(fixture.battleyeDir)).toBe(false);
    });

    it('reports PROFILE_DIR_MISSING and PROFILE_PATH_NOT_DIRECTORY without creating missing directories', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('dayzOffline.chernarusplus');

      const missingProfileName = 'missing-profiles';
      const missingProfilePath = path.join(fixture.installDir, missingProfileName);
      const missingRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: missingProfileName,
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(missingRes.valid).toBe(false);
      expect(missingRes.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(missingRes.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(missingRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
          code: 'PROFILE_DIR_MISSING',
        }),
      );
      expect(fs.existsSync(missingProfilePath)).toBe(false);

      const fileProfileName = 'profile-file.txt';
      const fileProfilePath = path.join(fixture.installDir, fileProfileName);
      fs.writeFileSync(fileProfilePath, 'not-a-dir');
      const notDirRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: fileProfileName,
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(notDirRes.valid).toBe(false);
      expect(notDirRes.paths.profilePath.exists).toBe(true);
      expect(notDirRes.paths.profilePath.isDirectory).toBe(false);
      expect(notDirRes.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(notDirRes.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
          code: 'PROFILE_PATH_NOT_DIRECTORY',
        }),
      );
    });

    it('rejects PROFILE_SYMLINK_ESCAPE when relative profilePath resolves outside installDir without running write probes', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('dayzOffline.chernarusplus');
      fs.rmSync(fixture.profileDir, { recursive: true, force: true });

      const externalProfile = path.join(fixture.root, 'external-profiles');
      fs.mkdirSync(path.join(externalProfile, 'BattlEye'), { recursive: true });
      fs.symlinkSync(externalProfile, fixture.profileDir, SYMLINK_DIR_TYPE);

      const openSpy = vi.spyOn(fs, 'openSync');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(openSpy).not.toHaveBeenCalled();
      expect(result.valid).toBe(false);
      expect(result.paths.profilePath).toEqual({
        target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
        configuredPath: 'profiles',
        resolvedPath: externalProfile,
        status: SERVER_FS_CHECK_STATUS.ERROR,
        exists: true,
        isDirectory: true,
        writable: null,
      });
      expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
          severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
          code: 'PROFILE_SYMLINK_ESCAPE',
          path: externalProfile,
        }),
      );
    });

    it('reports BATTLEYE_PATH_NOT_DIRECTORY when BattlEye is a file', () => {
      const fixture = createValidDayzFixture({ withBattlEye: false });
      fixture.createMission('dayzOffline.chernarusplus');
      fs.writeFileSync(fixture.battleyeDir, 'file-instead-of-dir');

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(false);
      expect(result.paths.battleyePath.exists).toBe(true);
      expect(result.paths.battleyePath.isDirectory).toBe(false);
      expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
          severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
          code: 'BATTLEYE_PATH_NOT_DIRECTORY',
        }),
      );
    });

    it('enforces GUARD-02 exclusive O_EXCL write probe, closes fd even if unlinkSync throws, and handles openSync failure cleanly', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('dayzOffline.chernarusplus');

      const origRealpath = fs.realpathSync.bind(fs);
      vi.spyOn(fs, 'realpathSync').mockImplementation(target => {
        if (
          String(target) === fixture.installDir ||
          String(target) === fixture.profileDir ||
          String(target) === fixture.battleyeDir
        ) {
          throw new Error('realpath fallback');
        }
        return origRealpath(target);
      });

      // Profile: openSync throws EROFS (fd remains undefined -> closeSync NOT called for profile)
      // BattlEye: openSync succeeds with fd=99, unlinkSync throws EPERM -> closeSync(99) MUST be called
      const openSpy = vi.spyOn(fs, 'openSync').mockImplementation(target => {
        if (String(target).startsWith(fixture.battleyeDir)) {
          return 99;
        }
        throw Object.assign(new Error('EROFS: read-only filesystem'), { code: 'EROFS' });
      });
      const closeSpy = vi.spyOn(fs, 'closeSync').mockImplementation(() => undefined);
      vi.spyOn(fs, 'unlinkSync').mockImplementation(() => {
        throw Object.assign(new Error('EPERM: cannot unlink'), { code: 'EPERM' });
      });

      const result = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: fixture.installDir,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(result.valid).toBe(false);
      expect(result.paths.profilePath.writable).toBe(false);
      expect(result.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(result.paths.battleyePath.writable).toBe(false);
      expect(result.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
          code: 'PROFILE_DIR_NOT_WRITABLE',
        }),
      );
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
          code: 'BATTLEYE_DIR_NOT_WRITABLE',
        }),
      );

      expect(openSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\.dsm_fs_probe_.*\.tmp$/),
        fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL,
        0o600,
      );
      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(closeSpy).toHaveBeenCalledWith(99);
    });

    it('marks relative profilePath and missionPath as skipped when installPath does not exist, while still rejecting non-relative paths', () => {
      const fixture = createValidDayzFixture();
      const missingInstall = path.join(fixture.root, 'missingInstall');

      const relativeRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: missingInstall,
        profilePath: 'profiles',
        missionPath: 'dayzOffline.chernarusplus',
      });

      expect(relativeRes.valid).toBe(false);
      expect(relativeRes.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(relativeRes.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(relativeRes.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(relativeRes.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);

      const nonRelativeRes = inspectHost({
        serverId: TEST_SERVER_ID,
        installPath: missingInstall,
        profilePath: fixture.profileDir,
        missionPath: fixture.mpmissionsDir,
      });

      expect(nonRelativeRes.valid).toBe(false);
      expect(nonRelativeRes.paths.installPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(nonRelativeRes.paths.profilePath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(nonRelativeRes.paths.battleyePath.status).toBe(SERVER_FS_CHECK_STATUS.SKIPPED);
      expect(nonRelativeRes.paths.missionPath.status).toBe(SERVER_FS_CHECK_STATUS.ERROR);
      expect(nonRelativeRes.issues.map(i => i.code)).toEqual([
        'INSTALL_DIR_MISSING',
        'PROFILE_PATH_NOT_RELATIVE',
        'MISSION_PATH_NOT_RELATIVE',
      ]);
    });
  });

  describe('Optional missionPath & findFirstValidMissionTemplate', () => {
    it.each([undefined, null, '', '   '])(
      'keeps valid: true and marks missionPath skipped when missionPath is %o',
      missionPath => {
        const fixture = createValidDayzFixture();
        fixture.createMission('dayzOffline.chernarusplus');

        const result = inspectHost({
          serverId: TEST_SERVER_ID,
          installPath: fixture.installDir,
          profilePath: 'profiles',
          missionPath,
        });

        expect(result.valid).toBe(true);
        expect(result.issues).toEqual([]);
        expect(result.paths.missionPath).toEqual({
          target: SERVER_FS_PATH_TARGET.MISSION_PATH,
          configuredPath: '',
          resolvedPath: null,
          status: SERVER_FS_CHECK_STATUS.SKIPPED,
          exists: false,
          isDirectory: null,
          hasInitScript: null,
          hasEconomyDb: null,
        });
        expect(result.discoveredMissions.map(m => m.name)).toContain('dayzOffline.chernarusplus');
      },
    );

    it('discovers the first valid mission with init.c and valid template characters, or returns null when absent/escaped', () => {
      const fixture = createValidDayzFixture();
      fixture.createMission('aaa.noInit', { init: false });
      fixture.createMission('bbb bad-space', { init: true });
      fixture.createMission('dayzOffline.enoch', { init: true });
      fixture.createMission('empty.chernarus', { init: true });

      expect(findFirstValidMissionTemplate(fixture.installDir)).toBe('dayzOffline.enoch');

      const bareDir = createTempRoot('dsm-no-missions-');
      expect(findFirstValidMissionTemplate(bareDir)).toBeNull();
    });
  });

  describe('golden table: every inspect() branch keeps its status and issues (R-FS-1, R-FS-2)', () => {
    const INSTALL = '/srv/dz';
    const EXE = `${INSTALL}/DayZServer`;
    const PROFILE = `${INSTALL}/profiles`;
    const BATTLEYE = `${PROFILE}/BattlEye`;
    const MPMISSIONS = `${INSTALL}/mpmissions`;
    const MISSION = `${MPMISSIONS}/m1`;

    interface VirtualHost {
      entries: Record<string, 'dir' | 'file'>;
      statErrors: Record<string, string>;
      denyAccess: Set<string>;
      denyExecute: Set<string>;
      realpaths: Record<string, string>;
      realpathFails: Set<string>;
      readdirFails: Set<string>;
      unwritable: Set<string>;
    }

    interface GoldenCase {
      name: string;
      input: { installPath: string; profilePath: string; missionPath?: string | null };
      tweak?: (host: VirtualHost) => void;
    }

    const validInput = { installPath: INSTALL, profilePath: 'profiles', missionPath: 'm1' };
    const withoutMission = { ...validInput, missionPath: undefined };

    const dropInstall = (h: VirtualHost) => {
      delete h.entries[INSTALL];
    };

    const goldenCases: GoldenCase[] = [
      { name: 'valid host', input: validInput },
      { name: 'lexically invalid install path', input: { ...validInput, installPath: '' } },
      { name: 'install path not absolute', input: { ...validInput, installPath: 'rel/dz' } },
      { name: 'install dir missing', input: validInput, tweak: dropInstall },
      {
        name: 'install dir stat denied',
        input: validInput,
        tweak: h => {
          delete h.entries[INSTALL];
          h.statErrors[INSTALL] = 'EACCES';
        },
      },
      {
        name: 'install path not a directory',
        input: validInput,
        tweak: h => {
          h.entries[INSTALL] = 'file';
        },
      },
      {
        name: 'install dir unreadable',
        input: validInput,
        tweak: h => {
          h.denyAccess.add(INSTALL);
        },
      },
      {
        name: 'executable missing',
        input: validInput,
        tweak: h => {
          delete h.entries[EXE];
        },
      },
      {
        name: 'executable not a file',
        input: validInput,
        tweak: h => {
          h.entries[EXE] = 'dir';
        },
      },
      {
        name: 'executable not executable',
        input: validInput,
        tweak: h => {
          h.denyExecute.add(EXE);
        },
      },
      { name: 'lexically invalid profile path', input: { ...validInput, profilePath: '' } },
      { name: 'profile path not relative', input: { ...validInput, profilePath: '/abs/profiles' } },
      { name: 'profile skipped when install is missing', input: validInput, tweak: dropInstall },
      {
        name: 'profile dir missing',
        input: validInput,
        tweak: h => {
          delete h.entries[PROFILE];
        },
      },
      {
        name: 'profile symlink escape',
        input: validInput,
        tweak: h => {
          h.realpaths[PROFILE] = '/elsewhere/profiles';
        },
      },
      {
        name: 'profile path not a directory',
        input: validInput,
        tweak: h => {
          h.entries[PROFILE] = 'file';
        },
      },
      {
        name: 'profile dir not writable',
        input: validInput,
        tweak: h => {
          h.unwritable.add(PROFILE);
        },
      },
      {
        name: 'battleye dir missing',
        input: validInput,
        tweak: h => {
          delete h.entries[BATTLEYE];
        },
      },
      {
        name: 'battleye path not a directory',
        input: validInput,
        tweak: h => {
          h.entries[BATTLEYE] = 'file';
        },
      },
      {
        name: 'battleye dir not writable',
        input: validInput,
        tweak: h => {
          h.unwritable.add(BATTLEYE);
        },
      },
      { name: 'mission path not set', input: withoutMission },
      {
        name: 'lexically invalid mission path',
        input: { ...validInput, missionPath: 'mpmissions/<bad>' },
      },
      { name: 'mission path not relative', input: { ...validInput, missionPath: '/abs/mission' } },
      { name: 'mission skipped when install is missing', input: validInput, tweak: dropInstall },
      { name: 'mission dir missing', input: { ...validInput, missionPath: 'nope' } },
      {
        name: 'mission symlink escape',
        input: validInput,
        tweak: h => {
          h.realpaths[MISSION] = '/elsewhere/m1';
        },
      },
      {
        name: 'mission path not a directory',
        input: { ...validInput, missionPath: 'afile' },
        tweak: h => {
          h.entries[`${MPMISSIONS}/afile`] = 'file';
        },
      },
      {
        name: 'mission dir unreadable',
        input: validInput,
        tweak: h => {
          h.denyAccess.add(MISSION);
        },
      },
      {
        name: 'mission init.c missing',
        input: validInput,
        tweak: h => {
          delete h.entries[`${MISSION}/init.c`];
        },
      },
      {
        name: 'mission economy db missing',
        input: validInput,
        tweak: h => {
          delete h.entries[`${MISSION}/db`];
        },
      },
      {
        name: 'mission init.c and economy db missing',
        input: validInput,
        tweak: h => {
          delete h.entries[`${MISSION}/init.c`];
          delete h.entries[`${MISSION}/db`];
        },
      },
      {
        name: 'mpmissions dir missing',
        input: validInput,
        tweak: h => {
          for (const key of Object.keys(h.entries)) {
            if (key === MPMISSIONS || key.startsWith(`${MPMISSIONS}/`)) delete h.entries[key];
          }
        },
      },
      {
        name: 'mpmissions not a directory',
        input: withoutMission,
        tweak: h => {
          h.entries[MPMISSIONS] = 'file';
        },
      },
      {
        name: 'mpmissions realpath unresolvable',
        input: withoutMission,
        tweak: h => {
          h.realpathFails.add(MPMISSIONS);
        },
      },
      {
        name: 'mpmissions unreadable',
        input: withoutMission,
        tweak: h => {
          h.readdirFails.add(MPMISSIONS);
        },
      },
    ];

    const buildHost = (): VirtualHost => ({
      entries: {
        [INSTALL]: 'dir',
        [EXE]: 'file',
        [PROFILE]: 'dir',
        [BATTLEYE]: 'dir',
        [MPMISSIONS]: 'dir',
        [MISSION]: 'dir',
        [`${MISSION}/init.c`]: 'file',
        [`${MISSION}/db`]: 'dir',
      },
      statErrors: {},
      denyAccess: new Set(),
      denyExecute: new Set(),
      realpaths: {},
      realpathFails: new Set(),
      readdirFails: new Set(),
      unwritable: new Set(),
    });

    const mountHost = (host: VirtualHost) => {
      const fsError = (code: string) => Object.assign(new Error(code), { code });
      vi.spyOn(fs, 'statSync').mockImplementation(target => {
        const key = String(target);
        const kind = host.entries[key];
        if (!kind) throw fsError(host.statErrors[key] ?? 'ENOENT');
        return { isDirectory: () => kind === 'dir', isFile: () => kind === 'file' } as fs.Stats;
      });
      vi.spyOn(fs, 'realpathSync').mockImplementation(target => {
        const key = String(target);
        if (host.realpathFails.has(key)) throw fsError('ENOENT');
        return host.realpaths[key] ?? key;
      });
      vi.spyOn(fs, 'accessSync').mockImplementation((target, mode) => {
        const key = String(target);
        if (host.denyAccess.has(key)) throw fsError('EACCES');
        if (mode === fs.constants.X_OK && host.denyExecute.has(key)) throw fsError('EACCES');
      });
      vi.spyOn(fs, 'readdirSync').mockImplementation(((target: fs.PathLike) => {
        const key = String(target);
        if (host.readdirFails.has(key)) throw fsError('EACCES');
        if (key !== MPMISSIONS) return [];
        return Object.entries(host.entries)
          .filter(
            ([entry]) => entry.startsWith(`${key}/`) && !entry.slice(key.length + 1).includes('/'),
          )
          .map(([entry, kind]) => ({
            name: entry.slice(key.length + 1),
            isDirectory: () => kind === 'dir',
            isSymbolicLink: () => false,
          }));
      }) as unknown as typeof fs.readdirSync);
      vi.spyOn(fs, 'openSync').mockImplementation(target => {
        const key = String(target);
        if (host.unwritable.has(key.slice(0, key.lastIndexOf('/')))) throw fsError('EACCES');
        return 42;
      });
      vi.spyOn(fs, 'closeSync').mockImplementation(() => undefined);
      vi.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);
    };

    const describePath = (status: object): string =>
      Object.entries(status)
        .filter(([key]) => key !== 'target')
        .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
        .join(' ');

    const runGolden = (testCase: GoldenCase) => {
      vi.restoreAllMocks();
      const host = buildHost();
      testCase.tweak?.(host);
      mountHost(host);
      // `platform` is the R-FS-3 input; process.platform is also set so the table holds before and after it.
      const input = { serverId: TEST_SERVER_ID, platform: 'linux' as const, ...testCase.input };
      const result = withMockedPlatform('linux', () => inspectHost(input));
      return {
        valid: result.valid,
        paths: [
          describePath(result.paths.installPath),
          describePath(result.paths.profilePath),
          describePath(result.paths.battleyePath),
          describePath(result.paths.missionPath),
        ],
        issues: result.issues.map(
          issue =>
            `${issue.target} ${issue.severity} ${issue.code} path=${issue.path} :: ${issue.message}`,
        ),
      };
    };

    it('GOLDEN: every branch reports the same status and issues', () => {
      const table = Object.fromEntries(
        goldenCases.map(testCase => [testCase.name, runGolden(testCase)]),
      );

      expect(table).toMatchInlineSnapshot(`
        {
          "battleye dir missing": {
            "issues": [
              "battleyePath warning BATTLEYE_DIR_MISSING path=/srv/dz/profiles/BattlEye :: BattlEye directory '/srv/dz/profiles/BattlEye' does not exist yet.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="warning" exists=false isDirectory=false writable=false",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": true,
          },
          "battleye dir not writable": {
            "issues": [
              "battleyePath error BATTLEYE_DIR_NOT_WRITABLE path=/srv/dz/profiles/BattlEye :: BattlEye directory '/srv/dz/profiles/BattlEye' is not writable by the Aegis service.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="error" exists=true isDirectory=true writable=false",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "battleye path not a directory": {
            "issues": [
              "battleyePath error BATTLEYE_PATH_NOT_DIRECTORY path=/srv/dz/profiles/BattlEye :: BattlEye path '/srv/dz/profiles/BattlEye' exists but is not a directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="error" exists=true isDirectory=false writable=false",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "executable missing": {
            "issues": [
              "installPath error EXECUTABLE_MISSING path=/srv/dz/DayZServer :: Required DayZ server executable 'DayZServer' was not found in '/srv/dz'.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "executable not a file": {
            "issues": [
              "installPath error EXECUTABLE_NOT_FILE path=/srv/dz/DayZServer :: Expected executable 'DayZServer' at '/srv/dz/DayZServer' is not a regular file.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "executable not executable": {
            "issues": [
              "installPath error EXECUTABLE_NOT_EXECUTABLE path=/srv/dz/DayZServer :: DayZ server binary 'DayZServer' lacks execute permissions (X_OK).",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=false",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "install dir missing": {
            "issues": [
              "installPath error INSTALL_DIR_MISSING path=/srv/dz :: Installation directory '/srv/dz' does not exist.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=false isDirectory=false executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "install dir stat denied": {
            "issues": [
              "installPath error INSTALL_DIR_NOT_READABLE path=/srv/dz :: Permission denied inspecting installation directory '/srv/dz'.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=false isDirectory=false executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "install dir unreadable": {
            "issues": [
              "installPath error INSTALL_DIR_NOT_READABLE path=/srv/dz :: Installation directory '/srv/dz' lacks read or traverse permissions.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "install path not a directory": {
            "issues": [
              "installPath error INSTALL_PATH_NOT_DIRECTORY path=/srv/dz :: Installation path '/srv/dz' exists but is not a directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=true isDirectory=false executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "install path not absolute": {
            "issues": [
              "installPath error INSTALL_PATH_NOT_ABSOLUTE path=rel/dz :: Installation path must be an absolute filesystem path.",
            ],
            "paths": [
              "configuredPath="rel/dz" resolvedPath=null status="error" exists=false isDirectory=null executablePath=null executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "lexically invalid install path": {
            "issues": [
              "installPath error PATH_LEXICAL_INVALID path= :: Path must be a non-empty string.",
            ],
            "paths": [
              "configuredPath="" resolvedPath=null status="error" exists=false isDirectory=null executablePath=null executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "lexically invalid mission path": {
            "issues": [
              "missionPath error PATH_LEXICAL_INVALID path=mpmissions/<bad> :: Path contains invalid filesystem characters.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="mpmissions/<bad>" resolvedPath=null status="error" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "lexically invalid profile path": {
            "issues": [
              "profilePath error PATH_LEXICAL_INVALID path= :: Path must be a non-empty string.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="" resolvedPath=null status="error" exists=false isDirectory=null writable=null",
              "configuredPath="BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "mission dir missing": {
            "issues": [
              "missionPath error MISSION_DIR_MISSING path=/srv/dz/mpmissions/nope :: Mission directory '/srv/dz/mpmissions/nope' does not exist.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="nope" resolvedPath="/srv/dz/mpmissions/nope" status="error" exists=false isDirectory=false hasInitScript=false hasEconomyDb=false",
            ],
            "valid": false,
          },
          "mission dir unreadable": {
            "issues": [
              "missionPath error MISSION_DIR_MISSING path=/srv/dz/mpmissions/m1 :: Mission directory '/srv/dz/mpmissions/m1' lacks read or traverse permissions.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="error" exists=true isDirectory=true hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "mission economy db missing": {
            "issues": [
              "missionPath warning MISSION_ECONOMY_DB_MISSING path=/srv/dz/mpmissions/m1 :: Mission directory '/srv/dz/mpmissions/m1' does not contain a 'db/' Central Economy directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="warning" exists=true isDirectory=true hasInitScript=true hasEconomyDb=false",
            ],
            "valid": true,
          },
          "mission init.c and economy db missing": {
            "issues": [
              "missionPath error MISSION_INIT_SCRIPT_MISSING path=/srv/dz/mpmissions/m1 :: Mission directory '/srv/dz/mpmissions/m1' is missing required 'init.c' entry script.",
              "missionPath warning MISSION_ECONOMY_DB_MISSING path=/srv/dz/mpmissions/m1 :: Mission directory '/srv/dz/mpmissions/m1' does not contain a 'db/' Central Economy directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="error" exists=true isDirectory=true hasInitScript=false hasEconomyDb=false",
            ],
            "valid": false,
          },
          "mission init.c missing": {
            "issues": [
              "missionPath error MISSION_INIT_SCRIPT_MISSING path=/srv/dz/mpmissions/m1 :: Mission directory '/srv/dz/mpmissions/m1' is missing required 'init.c' entry script.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="error" exists=true isDirectory=true hasInitScript=false hasEconomyDb=true",
            ],
            "valid": false,
          },
          "mission path not a directory": {
            "issues": [
              "missionPath error MISSION_PATH_NOT_DIRECTORY path=/srv/dz/mpmissions/afile :: Mission path '/srv/dz/mpmissions/afile' exists but is not a directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="afile" resolvedPath="/srv/dz/mpmissions/afile" status="error" exists=true isDirectory=false hasInitScript=false hasEconomyDb=false",
            ],
            "valid": false,
          },
          "mission path not relative": {
            "issues": [
              "missionPath error MISSION_PATH_NOT_RELATIVE path=/abs/mission :: Mission path must be relative to the installation path (e.g. mpmissions\\dayzOffline.chernarusplus).",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/abs/mission" resolvedPath=null status="error" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "mission path not set": {
            "issues": [],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": true,
          },
          "mission skipped when install is missing": {
            "issues": [
              "installPath error INSTALL_DIR_MISSING path=/srv/dz :: Installation directory '/srv/dz' does not exist.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=false isDirectory=false executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "mission symlink escape": {
            "issues": [
              "missionPath error MISSION_SYMLINK_ESCAPE path=/elsewhere/m1 :: Mission path 'm1' resolves outside the permitted DayZ installation boundary.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/elsewhere/m1" status="error" exists=true isDirectory=true hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "mpmissions dir missing": {
            "issues": [
              "missionPath warning MPMISSIONS_DIR_MISSING path=/srv/dz/mpmissions :: No 'mpmissions' directory was found under '/srv/dz'.",
              "missionPath error MISSION_DIR_MISSING path=/srv/dz/mpmissions/m1 :: Mission directory '/srv/dz/mpmissions/m1' does not exist.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="error" exists=false isDirectory=false hasInitScript=false hasEconomyDb=false",
            ],
            "valid": false,
          },
          "mpmissions not a directory": {
            "issues": [
              "missionPath warning MPMISSIONS_PATH_NOT_DIRECTORY path=/srv/dz/mpmissions :: Expected 'mpmissions' at '/srv/dz/mpmissions' is not a directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": true,
          },
          "mpmissions realpath unresolvable": {
            "issues": [
              "missionPath warning MPMISSIONS_DIR_MISSING path=/srv/dz/mpmissions :: Unable to resolve 'mpmissions' directory at '/srv/dz/mpmissions'.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": true,
          },
          "mpmissions unreadable": {
            "issues": [
              "missionPath warning MPMISSIONS_DIR_MISSING path=/srv/dz/mpmissions :: Unable to read 'mpmissions' directory at '/srv/dz/mpmissions'.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": true,
          },
          "profile dir missing": {
            "issues": [
              "profilePath error PROFILE_DIR_MISSING path=/srv/dz/profiles :: Profile directory '/srv/dz/profiles' does not exist.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="error" exists=false isDirectory=false writable=false",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "profile dir not writable": {
            "issues": [
              "profilePath error PROFILE_DIR_NOT_WRITABLE path=/srv/dz/profiles :: Profile directory '/srv/dz/profiles' is not writable by the Aegis service.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="error" exists=true isDirectory=true writable=false",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "profile path not a directory": {
            "issues": [
              "profilePath error PROFILE_PATH_NOT_DIRECTORY path=/srv/dz/profiles :: Profile path '/srv/dz/profiles' exists but is not a directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="error" exists=true isDirectory=false writable=false",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "profile path not relative": {
            "issues": [
              "profilePath error PROFILE_PATH_NOT_RELATIVE path=/abs/profiles :: Profile path must be relative to the installation path (e.g. profiles).",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="/abs/profiles" resolvedPath=null status="error" exists=false isDirectory=null writable=null",
              "configuredPath="/abs/profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "profile skipped when install is missing": {
            "issues": [
              "installPath error INSTALL_DIR_MISSING path=/srv/dz :: Installation directory '/srv/dz' does not exist.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="error" exists=false isDirectory=false executablePath="/srv/dz/DayZServer" executablePresent=false executableRunnable=false",
              "configuredPath="profiles" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath=null status="skipped" exists=false isDirectory=null hasInitScript=null hasEconomyDb=null",
            ],
            "valid": false,
          },
          "profile symlink escape": {
            "issues": [
              "profilePath error PROFILE_SYMLINK_ESCAPE path=/elsewhere/profiles :: Profile directory resolves outside the installation directory.",
            ],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/elsewhere/profiles" status="error" exists=true isDirectory=true writable=null",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath=null status="skipped" exists=false isDirectory=null writable=null",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": false,
          },
          "valid host": {
            "issues": [],
            "paths": [
              "configuredPath="/srv/dz" resolvedPath="/srv/dz" status="valid" exists=true isDirectory=true executablePath="/srv/dz/DayZServer" executablePresent=true executableRunnable=true",
              "configuredPath="profiles" resolvedPath="/srv/dz/profiles" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="/srv/dz/profiles/BattlEye" resolvedPath="/srv/dz/profiles/BattlEye" status="valid" exists=true isDirectory=true writable=true",
              "configuredPath="m1" resolvedPath="/srv/dz/mpmissions/m1" status="valid" exists=true isDirectory=true hasInitScript=true hasEconomyDb=true",
            ],
            "valid": true,
          },
        }
      `);
    });
  });

  describe('platform input (R-FS-3)', () => {
    const buildPlatformHost = (installPath: string, exePath: string) => {
      vi.spyOn(fs, 'statSync').mockImplementation(target => {
        const key = String(target);
        if (key === installPath)
          return { isDirectory: () => true, isFile: () => false } as fs.Stats;
        if (key === exePath) return { isDirectory: () => false, isFile: () => true } as fs.Stats;
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      });
      vi.spyOn(fs, 'realpathSync').mockImplementation(target => String(target));
      vi.spyOn(fs, 'accessSync').mockImplementation(() => undefined);
      vi.spyOn(fs, 'readdirSync').mockReturnValue(
        [] as unknown as ReturnType<typeof fs.readdirSync>,
      );
    };

    it('uses the win32 executable name when platform is win32 even if the host reports linux', () => {
      buildPlatformHost('C:\\dz', 'C:\\dz\\DayZServer_x64.exe');

      const result = withMockedPlatform('linux', () =>
        inspectHost({
          serverId: TEST_SERVER_ID,
          platform: 'win32',
          installPath: 'C:\\dz',
          profilePath: 'profiles',
        }),
      );

      expect(result.platform).toBe('win32');
      expect(result.paths.installPath.executablePath).toBe('C:\\dz\\DayZServer_x64.exe');
      expect(result.paths.installPath.executableRunnable).toBe(true);
    });

    it('uses the linux executable name when platform is linux even if the host reports win32', () => {
      buildPlatformHost('/srv/dz', '/srv/dz/DayZServer');

      const result = withMockedPlatform('win32', () =>
        inspectHost({
          serverId: TEST_SERVER_ID,
          platform: 'linux',
          installPath: '/srv/dz',
          profilePath: 'profiles',
        }),
      );

      expect(result.platform).toBe('linux');
      expect(result.paths.installPath.executablePath).toBe('/srv/dz/DayZServer');
      expect(result.paths.installPath.executableRunnable).toBe(true);
    });
  });

  describe('singleton export', () => {
    it('exports singleton serverFsInspectorService instance', () => {
      expect(serverFsInspectorService).toBeInstanceOf(ServerFsInspectorService);
    });
  });
});
