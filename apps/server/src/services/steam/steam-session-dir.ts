import fs from 'node:fs';
import path from 'node:path';

import { pathExists } from './steam-fs';

const CONFIG_FILES = ['config.vdf', 'config.vdf.bak'];

/**
 * Folders where SteamCMD keeps `ssfn*` files and `config/config.vdf`.
 * The platform parameter exists so a verified Linux location can be added here.
 * shortcut: the folder of the binary on every platform, and none when the path is not a file; the Linux location is unverified.
 */
export async function getSteamSessionDirs(
  binaryPath: string,
  _platform: NodeJS.Platform = process.platform,
): Promise<string[]> {
  try {
    return (await fs.promises.stat(binaryPath)).isFile() ? [path.dirname(binaryPath)] : [];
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
