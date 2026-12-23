import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { detectSteamCmdCandidates, parseLibraryFoldersVdf } from './steam-detect.service';

describe('steam-detect.service', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-steam-detect-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('parses Steam libraryfolders.vdf paths', () => {
    const vdf = `
      "libraryfolders"
      {
        "0"
        {
          "path"    "C:\\\\Program Files (x86)\\\\Steam"
        }
        "1"
        {
          "path"    "D:\\\\SteamLibrary"
        }
      }
    `;
    expect(parseLibraryFoldersVdf(vdf)).toEqual([
      'C:\\Program Files (x86)\\Steam',
      'D:\\SteamLibrary',
    ]);
  });

  it('ranks managed, PATH, default, and Steam library candidates without duplicates', async () => {
    const managedDir = path.join(tmpDir, 'managed');
    const pathDir = path.join(tmpDir, 'bin');
    const libRoot = path.join(tmpDir, 'SteamLibrary');
    const libSteamCmdDir = path.join(libRoot, 'steamapps', 'common', 'SteamCMD');

    fs.mkdirSync(managedDir, { recursive: true });
    fs.mkdirSync(pathDir, { recursive: true });
    fs.mkdirSync(libSteamCmdDir, { recursive: true });

    const binName = process.platform === 'win32' ? 'steamcmd.exe' : 'steamcmd.sh';
    const managedBin = path.join(managedDir, binName);
    const pathBin = path.join(pathDir, binName);
    const libBin = path.join(libSteamCmdDir, binName);

    fs.writeFileSync(managedBin, 'fake', { mode: 0o755 });
    fs.writeFileSync(pathBin, 'fake', { mode: 0o755 });
    fs.writeFileSync(libBin, 'fake', { mode: 0o755 });

    const vdfPath = path.join(tmpDir, 'libraryfolders.vdf');
    fs.writeFileSync(
      vdfPath,
      `"libraryfolders" { "0" { "path" "${libRoot.replace(/\\/g, '\\\\')}" } }`,
    );

    const candidates = await detectSteamCmdCandidates({
      managedDir,
      envPath: `${pathDir}${process.platform === 'win32' ? ';' : ':'}${managedDir}`,
      defaultCandidates: [],
      libraryVdfPaths: [vdfPath],
    });

    expect(candidates.map(c => c.source)).toEqual(['managed', 'path', 'steam_library']);
    expect(candidates.map(c => c.path)).toEqual([
      path.resolve(managedBin),
      path.resolve(pathBin),
      path.resolve(libBin),
    ]);
  });

  it.runIf(process.platform === 'win32')(
    'reads the Windows Steam library list from the Program Files (x86) location by default',
    async () => {
      const libRoot = path.join(tmpDir, 'SteamLibrary');
      const libBin = path.join(libRoot, 'steamapps', 'common', 'SteamCMD', 'steamcmd.exe');
      fs.mkdirSync(path.dirname(libBin), { recursive: true });
      fs.writeFileSync(libBin, 'fake');
      const steamApps = path.join(tmpDir, 'pf86', 'Steam', 'steamapps');
      fs.mkdirSync(steamApps, { recursive: true });
      fs.writeFileSync(
        path.join(steamApps, 'libraryfolders.vdf'),
        `"libraryfolders" { "0" { "path" "${libRoot.replace(/\\/g, '\\\\')}" } }`,
      );
      vi.stubEnv('ProgramFiles(x86)', path.join(tmpDir, 'pf86'));

      const candidates = await detectSteamCmdCandidates({
        managedDir: path.join(tmpDir, 'managed'),
        envPath: '',
        platform: 'win32',
      });

      expect(candidates).toContainEqual({
        path: path.resolve(libBin),
        source: 'steam_library',
        executable: true,
      });
    },
  );

  describe('Linux host layout (simulated filesystem)', () => {
    const HOME = '/home/operator';
    const LIB_ROOT = '/mnt/games';
    const VDF = `${HOME}/.local/share/Steam/steamapps/libraryfolders.vdf`;
    const files = new Map<string, { executable: boolean }>();

    beforeEach(() => {
      files.clear();
      vi.spyOn(os, 'homedir').mockReturnValue(HOME);
      vi.spyOn(fs.promises, 'access').mockImplementation(async (target, mode) => {
        const entry = files.get(String(target));
        if (!entry) throw new Error('ENOENT');
        if (mode === fs.constants.X_OK && !entry.executable) throw new Error('EACCES');
      });
      vi.spyOn(fs.promises, 'stat').mockImplementation((async (target: fs.PathLike) => {
        if (String(target).endsWith('/broken-stat')) throw new Error('EIO');
        return { isFile: () => !String(target).endsWith('/directory') };
      }) as unknown as typeof fs.promises.stat);
      vi.spyOn(fs.promises, 'readFile').mockImplementation(
        (async () =>
          `"libraryfolders" { "0" { "path" "${LIB_ROOT}" } }`) as unknown as typeof fs.promises.readFile,
      );
    });

    it('probes the default Linux binary locations and the home Steam library list', async () => {
      files.set('/usr/games/steamcmd', { executable: true });
      files.set('/opt/steamcmd/steamcmd.sh', { executable: false });
      files.set(VDF, { executable: false });
      files.set(`${LIB_ROOT}/steamapps/common/SteamCMD/steamcmd.sh`, { executable: true });

      const candidates = await detectSteamCmdCandidates({
        managedDir: '/srv/aegis/steamcmd',
        envPath: '',
        platform: 'linux',
      });

      expect(candidates).toEqual([
        { path: '/usr/games/steamcmd', source: 'default', executable: true },
        {
          path: `${LIB_ROOT}/steamapps/common/SteamCMD/steamcmd.sh`,
          source: 'steam_library',
          executable: true,
        },
        { path: '/opt/steamcmd/steamcmd.sh', source: 'default', executable: false },
      ]);
    });

    it('skips a candidate that cannot be stat-ed or is not a regular file', async () => {
      files.set('/usr/games/broken-stat', { executable: true });
      files.set('/usr/local/bin/directory', { executable: true });

      const candidates = await detectSteamCmdCandidates({
        managedDir: '/srv/aegis/steamcmd',
        envPath: '',
        platform: 'linux',
        defaultCandidates: ['/usr/games/broken-stat', '/usr/local/bin/directory'],
        libraryVdfPaths: [],
      });

      expect(candidates).toEqual([]);
    });

    it('ranks a PATH hit once when it is also a default location', async () => {
      files.set('/usr/games/steamcmd', { executable: true });

      const candidates = await detectSteamCmdCandidates({
        managedDir: '/srv/aegis/steamcmd',
        envPath: '/usr/games',
        platform: 'linux',
        libraryVdfPaths: [],
      });

      expect(candidates).toEqual([
        { path: '/usr/games/steamcmd', source: 'path', executable: true },
      ]);
    });
  });
});
