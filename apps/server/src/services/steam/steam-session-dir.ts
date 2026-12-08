import fs from 'node:fs';
import path from 'node:path';

import { pathExists } from './steam-fs';

const CONFIG_FILES = ['config.vdf', 'config.vdf.bak'];

/**
 * Folders where SteamCMD keeps `ssfn*` files and `config/config.vdf`.
 * Linux: SteamCMD writes them to `$HOME/Steam`; every run gets HOME = the binary folder
 * (`runSteamCmdSignIn`), so this is `<binary folder>/Steam` and the user's `~/Steam` is never touched.
 * Windows: the folder of the binary. On both, none when the path is not a file.
 * shortcut: macOS uses the Windows rule but is unverified; check where SteamCMD writes there before supporting it.
 */
export async function getSteamSessionDirs(
  binaryPath: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string[]> {
  try {
    if (!(await fs.promises.stat(binaryPath)).isFile()) return [];
    const binaryDir = path.dirname(binaryPath);
    return [platform === 'linux' ? path.join(binaryDir, 'Steam') : binaryDir];
  } catch {
    // The binary path does not exist: there is no session folder.
    return [];
  }
}

function accountsBlock(vdf: string): string {
  const start = /"Accounts"\s*\{/i.exec(vdf);
  if (!start) return '';
  const open = start.index + start[0].length;
  let depth = 1;
  let end = vdf.length;
  for (let i = open; i < end; i++) {
    if (vdf[i] === '{') depth++;
    if (vdf[i] === '}' && --depth === 0) end = i;
  }
  return vdf.slice(open, end);
}

async function listsAccount(vdfPath: string, username: string): Promise<boolean> {
  const wanted = `"${username}"`.toLowerCase();
  return accountsBlock(await fs.promises.readFile(vdfPath, 'utf8'))
    .split('\n')
    .some(line => line.trim().toLowerCase() === wanted);
}

/** True when SteamCMD kept a login: an `ssfn*` file, or `config.vdf` that lists the account. */
export async function hasSteamSession(dirs: string[], username: string): Promise<boolean> {
  for (const dir of dirs) {
    try {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      if (
        entries.some(entry => entry.isFile() && entry.name.startsWith('ssfn')) ||
        (await listsAccount(path.join(dir, 'config', 'config.vdf'), username))
      ) {
        return true;
      }
    } catch {
      // an unreadable folder holds no session
    }
  }
  return false;
}

/** Removes `ssfn*` files and `config/config.vdf` (with its backup). Returns the number of files removed. */
export async function clearSteamSessionFiles(dirs: string[]): Promise<number> {
  let cleared = 0;
  for (const dir of dirs) {
    if (!(await pathExists(dir))) continue;
    for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith('ssfn')) {
        await fs.promises.unlink(path.join(dir, entry.name));
        cleared++;
      }
    }
    for (const name of CONFIG_FILES) {
      const file = path.join(dir, 'config', name);
      if (await pathExists(file)) {
        await fs.promises.unlink(file);
        cleared++;
      }
    }
  }
  return cleared;
}
