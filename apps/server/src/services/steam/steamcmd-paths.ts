import fs from 'node:fs';
import path from 'node:path';

import { ServiceError } from '../service-error';

import { pathExists } from './steam-fs';
import type { SteamPathService } from './steam-path.service';

export interface StorageFolderCheck {
  writable: boolean;
  freeBytes: number | null;
  /** False only for a configured folder that is not writable; an unset folder is optional. */
  ok: boolean;
}

/**
 * Refuses an unset, blank or relative SteamCMD path: `path.resolve` would turn it into
 * the Aegis working directory, where session files would be deleted and SteamCMD started.
 */
export function requireSteamCmdPath(value: string | null): string {
  const trimmed = value?.trim();
  if (!trimmed || !path.isAbsolute(trimmed)) {
    throw new ServiceError(409, 'INVALID_STEAMCMD_PATH', 'The SteamCMD path is not configured.');
  }
  return trimmed;
}

/** The configured SteamCMD binary; a folder resolves to the steamcmd.exe or steamcmd.sh inside it. */
export async function resolveSteamCmdBinary(configuredPath: string | null): Promise<string> {
  const resolved = path.resolve(requireSteamCmdPath(configuredPath));
  try {
    if ((await fs.promises.stat(resolved)).isDirectory()) {
      const winExe = path.join(resolved, 'steamcmd.exe');
      if (await pathExists(winExe)) return winExe;
      const shExe = path.join(resolved, 'steamcmd.sh');
      if (await pathExists(shExe)) return shExe;
    }
  } catch (err) {
    // an absent path resolves to itself; any other failure is real
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err;
  }
  return resolved;
}

/** The folder SteamCMD starts in: the working folder when it exists, else the binary's folder. */
export async function steamCmdWorkingDir(
  metaPath: string | null,
  binaryPath: string,
): Promise<string> {
  const meta = metaPath?.trim();
  return meta && (await pathExists(meta)) ? meta : path.dirname(binaryPath);
}

function formatFreeGb(freeBytes: number | null): string {
  return freeBytes === null
    ? 'free space unknown'
    : `${(freeBytes / 1024 ** 3).toFixed(2)} GB free`;
}

/** Checks one storage folder for diagnostics and logs the result under `label`. */
export async function checkStorageFolder(
  paths: SteamPathService,
  value: string | null,
  label: string,
  logs: string[],
): Promise<StorageFolderCheck> {
  if (!value) {
    logs.push(`[${new Date().toISOString()}] ${label} check: NOT CONFIGURED`);
    return { writable: false, freeBytes: null, ok: true };
  }
  const check = await paths.validateStoragePath(value);
  const freeBytes = check.freeBytes ?? (await paths.getAvailableDiskSpace(value)) ?? null;
  logs.push(
    `[${new Date().toISOString()}] ${label} check: ${check.valid ? 'WRITABLE' : 'UNWRITABLE'} (${formatFreeGb(freeBytes)})`,
  );
  return { writable: check.valid, freeBytes, ok: check.valid };
}
