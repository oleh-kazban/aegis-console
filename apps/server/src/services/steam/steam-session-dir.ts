import fs from 'node:fs';
import path from 'node:path';

const CONFIG_FILES = ['config.vdf', 'config.vdf.bak'];

/**
 * Folders where SteamCMD keeps `ssfn*` files and `config/config.vdf`.
 * The platform parameter exists so a verified Linux location can be added here.
 * shortcut: the folder of the binary on every platform, and none when the path is not a file; the Linux location is unverified.
 */
export function getSteamSessionDirs(
  binaryPath: string,
  _platform: NodeJS.Platform = process.platform,
): string[] {
  try {
    return fs.statSync(binaryPath).isFile() ? [path.dirname(binaryPath)] : [];
  } catch {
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

function listsAccount(vdfPath: string, username: string): boolean {
  const wanted = `"${username}"`.toLowerCase();
  return accountsBlock(fs.readFileSync(vdfPath, 'utf8'))
    .split('\n')
    .some(line => line.trim().toLowerCase() === wanted);
}

/** True when SteamCMD kept a login: an `ssfn*` file, or `config.vdf` that lists the account. */
export function hasSteamSession(dirs: string[], username: string): boolean {
  return dirs.some(dir => {
    try {
      return (
        fs
          .readdirSync(dir, { withFileTypes: true })
          .some(entry => entry.isFile() && entry.name.startsWith('ssfn')) ||
        listsAccount(path.join(dir, 'config', 'config.vdf'), username)
      );
    } catch {
      return false;
    }
  });
}

/** Removes `ssfn*` files and `config/config.vdf` (with its backup). Returns the number of files removed. */
export function clearSteamSessionFiles(dirs: string[]): number {
  let cleared = 0;
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith('ssfn')) {
        fs.unlinkSync(path.join(dir, entry.name));
        cleared++;
      }
    }
    for (const name of CONFIG_FILES) {
      const file = path.join(dir, 'config', name);
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
        cleared++;
      }
    }
  }
  return cleared;
}
