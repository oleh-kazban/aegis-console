import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { detectSteamCmdCandidates, parseLibraryFoldersVdf } from './steam-detect.service';

describe('steam-detect.service', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-steam-detect-'));
  });

  afterEach(() => {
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
});
