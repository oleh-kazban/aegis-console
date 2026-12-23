import fs from 'node:fs';
import path from 'node:path';

import {
  type ApiErrorCode,
  MOD_INSTALL_STATUS,
  MOD_LOAD_TARGET,
  type ModFailureReasonCode,
  modFolderNameSchema,
  type ModInstallStatus,
  type ModLoadTarget,
} from '@aegis/api-contracts';

import { ServiceError } from '../service-error';

import { isPathContainedWithin, safeLstat, safeRealpath, safeStat } from './server-path-safety';

const META_READ_LIMIT = 64 * 1024;

export function workshopItemContentPath(
  steamWorkshopPath: string,
  workshopAppId: number,
  workshopId: string,
): string {
  return path.join(
    path.resolve(steamWorkshopPath),
    'steamapps',
    'workshop',
    'content',
    String(workshopAppId),
    workshopId,
  );
}

/** Reads `publishedid` from `<dir>/meta.cpp` (bounded 64 KiB read). */
export function readModPublishedId(folderPath: string): string | null {
  const metaPath = path.join(folderPath, 'meta.cpp');
  try {
    const fd = fs.openSync(metaPath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    try {
      if (!fs.fstatSync(fd).isFile()) return null;
      const buffer = Buffer.alloc(META_READ_LIMIT);
      const length = fs.readSync(fd, buffer, 0, META_READ_LIMIT, 0);
      const text = buffer.toString('utf8', 0, length);
      const id = text
        .split('\n')
        .map(line => /^\s*publishedid\s*=\s*(\d{1,20})\s*;/.exec(line)?.[1])
        .find(Boolean);
      return id && !/^0+$/.test(id) ? id : null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * Recursively lowercases filenames inside a Workshop mod folder for Linux DayZ servers.
 * Refuses to rename if two sibling entries would collide on lowercase name.
 */
export function normalizeLinuxModCase(rootDir: string): void {
  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const lowerSet = new Set<string>();
    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      if (lowerSet.has(lower)) {
        throw new ServiceError(
          409,
          'VALIDATION_FAILED',
          `Case collision while normalizing mod folder '${dir}': '${entry.name}'.`,
        );
      }
      lowerSet.add(lower);
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const currentPath = path.join(dir, entry.name);
      const lowerName = entry.name.toLowerCase();
      let finalPath = currentPath;
      if (entry.name !== lowerName) {
        finalPath = path.join(dir, lowerName);
        fs.renameSync(currentPath, finalPath);
      }
      if (entry.isDirectory()) {
        walk(finalPath);
      }
    }
  };
  walk(rootDir);
}

/** A link failure that also names its per-mod reason code; the message may hold paths (log only). */
export class ModLinkError extends ServiceError {
  constructor(
    statusCode: number,
    errorCode: ApiErrorCode,
    message: string,
    readonly reasonCode: ModFailureReasonCode,
  ) {
    super(statusCode, errorCode, message);
    this.name = 'ModLinkError';
  }
}

export interface LinkWorkshopModOptions {
  installPath: string;
  folderName: string;
  workshopDir: string;
  workshopId: string;
  platform?: NodeJS.Platform;
}

/**
 * Mounts a downloaded Workshop mod into `<installPath>/@<folderName>` using an NTFS junction
 * (Windows) or POSIX symlink (Linux). Never overwrites a real non-link directory.
 */
export function linkWorkshopMod(options: LinkWorkshopModOptions): string {
  const platform = options.platform ?? process.platform;
  const folderName = options.folderName.trim();
  const parsedFolder = modFolderNameSchema.safeParse(folderName);
  if (!parsedFolder.success) {
    throw new ModLinkError(
      400,
      'VALIDATION_FAILED',
      `Invalid mod folder name '${folderName}'.`,
      'LINK_FAILED',
    );
  }

  const installReal = safeRealpath(options.installPath);
  if (!installReal) {
    throw new ModLinkError(
      400,
      'STORAGE_PATH_INVALID',
      `Server install path does not exist: '${options.installPath}'.`,
      'LINK_FAILED',
    );
  }

  const workshopReal = safeRealpath(options.workshopDir);
  if (!workshopReal || !safeStat(workshopReal).exists) {
    throw new ModLinkError(
      404,
      'MOD_NOT_FOUND',
      `Downloaded Workshop content not found at '${options.workshopDir}'.`,
      'CONTENT_MISSING',
    );
  }

  const publishedId = readModPublishedId(workshopReal);
  if (publishedId && publishedId !== options.workshopId) {
    throw new ModLinkError(
      409,
      'VALIDATION_FAILED',
      `Workshop folder meta.cpp publishedid (${publishedId}) does not match expected ${options.workshopId}.`,
      'META_MISMATCH',
    );
  }

  if (platform === 'linux') {
    normalizeLinuxModCase(workshopReal);
  }

  const linkPath = path.join(installReal, folderName);
  if (!isPathContainedWithin(linkPath, installReal, platform, false)) {
    throw new ModLinkError(
      400,
      'STORAGE_PATH_INVALID',
      `Mod link path escapes server install directory: '${folderName}'.`,
      'LINK_FAILED',
    );
  }

  const existing = safeLstat(linkPath);
  if (existing.exists) {
    if (!existing.stat.isSymbolicLink()) {
      throw new ModLinkError(
        409,
        'MOD_ALREADY_INSTALLED',
        `Cannot link '${folderName}': a real directory already exists at '${linkPath}'.`,
        'REAL_FOLDER_EXISTS',
      );
    }
    fs.unlinkSync(linkPath);
  }

  fs.symlinkSync(workshopReal, linkPath, platform === 'win32' ? 'junction' : 'dir');
  return linkPath;
}

/**
 * Safely removes `<installPath>/@<folderName>` ONLY if it is a symlink/junction.
 * Real directories are never deleted. Returns true if a link was removed.
 */
export function unlinkServerMod(
  installPath: string,
  folderName: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const trimmed = folderName.trim();
  if (!trimmed || modFolderNameSchema.safeParse(trimmed).data !== trimmed) {
    return false;
  }
  const installReal = safeRealpath(installPath);
  if (!installReal) return false;

  const linkPath = path.join(installReal, trimmed);
  /* v8 ignore if -- @preserve: unreachable, trimmed passed modFolderNameSchema so it holds no separators or dot segments */
  if (!isPathContainedWithin(linkPath, installReal, platform, false)) {
    return false;
  }

  const existing = safeLstat(linkPath);
  if (!existing.exists || !existing.stat.isSymbolicLink()) {
    return false;
  }

  fs.unlinkSync(linkPath);
  return true;
}

export type ModBackupReasonCode = 'STORAGE_PATH_INVALID' | 'NOT_A_REAL_FOLDER' | 'BACKUP_FAILED';

/** A backup or restore failure with its per-mod reason code; the message may hold paths (log only). */
export class ModBackupError extends ServiceError {
  constructor(
    errorCode: ApiErrorCode,
    message: string,
    readonly reasonCode: ModBackupReasonCode,
  ) {
    super(400, errorCode, message);
    this.name = 'ModBackupError';
  }
}

const MAX_BACKUP_COUNTER = 99;

function backupTimestamp(now: Date): string {
  const p = (n: number, len = 2) => String(n).padStart(len, '0');
  return (
    `${p(now.getFullYear(), 4)}${p(now.getMonth() + 1)}${p(now.getDate())}` +
    `-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  );
}

export interface BackupRealModFolderOptions {
  installPath: string;
  folderName: string;
  now?: Date;
  platform?: NodeJS.Platform;
}

/**
 * Renames the real directory `<installPath>/<folderName>` to `<folderName>.bak-<yyyymmdd-hhmmss>`
 * (`-2`..`-99` when taken). Rename only: nothing is deleted or overwritten. Synchronous, so a caller
 * can hold its guards across the rename.
 */
export function backupRealModFolder(options: BackupRealModFolderOptions): {
  backupName: string;
  backupPath: string;
  linkPath: string;
} {
  const platform = options.platform ?? process.platform;
  const folderName = options.folderName.trim();
  if (!modFolderNameSchema.safeParse(folderName).success) {
    throw new ModBackupError(
      'STORAGE_PATH_INVALID',
      `Invalid mod folder name '${folderName}'.`,
      'STORAGE_PATH_INVALID',
    );
  }
  const installReal = safeRealpath(options.installPath);
  if (!installReal) {
    throw new ModBackupError(
      'STORAGE_PATH_INVALID',
      `Server install path does not exist: '${options.installPath}'.`,
      'STORAGE_PATH_INVALID',
    );
  }
  const linkPath = path.join(installReal, folderName);
  /* v8 ignore if -- @preserve: defence in depth, unreachable after modFolderNameSchema */
  if (
    path.dirname(linkPath) !== installReal ||
    !isPathContainedWithin(linkPath, installReal, platform, false)
  ) {
    throw new ModBackupError(
      'STORAGE_PATH_INVALID',
      `Mod folder is not a direct child of the install directory: '${folderName}'.`,
      'STORAGE_PATH_INVALID',
    );
  }
  const existing = safeLstat(linkPath);
  if (!existing.exists || existing.stat.isSymbolicLink() || !existing.stat.isDirectory()) {
    throw new ModBackupError(
      'VALIDATION_FAILED',
      `'${folderName}' is not a real folder.`,
      'NOT_A_REAL_FOLDER',
    );
  }

  const base = `${folderName}.bak-${backupTimestamp(options.now ?? new Date())}`;
  for (let counter = 1; counter <= MAX_BACKUP_COUNTER; counter++) {
    const backupName = counter === 1 ? base : `${base}-${counter}`;
    const backupPath = path.join(installReal, backupName);
    if (safeLstat(backupPath).exists) continue;
    try {
      fs.renameSync(linkPath, backupPath);
    } catch (err) {
      throw new ModBackupError(
        'VALIDATION_FAILED',
        `Could not rename '${linkPath}' to '${backupName}': ${err instanceof Error ? err.message : String(err)}`,
        'BACKUP_FAILED',
      );
    }
    return { backupName, backupPath, linkPath };
  }
  throw new ModBackupError(
    'VALIDATION_FAILED',
    `No free backup name for '${folderName}' (tried ${MAX_BACKUP_COUNTER}).`,
    'BACKUP_FAILED',
  );
}

/** Renames a backup back to `linkPath`, only when `linkPath` is absent and the backup is a directory. */
export function restoreModFolderBackup(linkPath: string, backupPath: string): void {
  if (safeLstat(linkPath).exists) {
    throw new ModBackupError(
      'VALIDATION_FAILED',
      `Cannot restore backup '${path.basename(backupPath)}': '${linkPath}' already exists.`,
      'BACKUP_FAILED',
    );
  }
  const backup = safeLstat(backupPath);
  if (!backup.exists || !backup.stat.isDirectory()) {
    throw new ModBackupError(
      'VALIDATION_FAILED',
      `Backup '${path.basename(backupPath)}' is not a directory.`,
      'BACKUP_FAILED',
    );
  }
  try {
    fs.renameSync(backupPath, linkPath);
  } catch (err) {
    throw new ModBackupError(
      'VALIDATION_FAILED',
      `Restore failed; the original folder is kept as '${path.basename(backupPath)}': ${err instanceof Error ? err.message : String(err)}`,
      'BACKUP_FAILED',
    );
  }
}

/**
 * Probes `<installPath>/@<folderName>` and `<installPath>/keys/` for a mod's on-disk status.
 * With `workshop`, a real (non-link) directory reports `real_folder`.
 */
export function probeModInstallStatus(params: {
  installPath: string;
  folderName: string;
  enabled: boolean;
  loadTarget: ModLoadTarget;
  trackedKeyNames?: readonly string[];
  workshop?: boolean;
}): ModInstallStatus {
  const { installPath, folderName, enabled, loadTarget, trackedKeyNames, workshop } = params;
  const trimmed = folderName.trim();
  if (!trimmed || !path.isAbsolute(installPath)) {
    return MOD_INSTALL_STATUS.MISSING;
  }

  const linkPath = path.join(installPath, trimmed);
  const lstat = safeLstat(linkPath);
  if (!lstat.exists) {
    return MOD_INSTALL_STATUS.MISSING;
  }

  if (workshop && lstat.stat.isDirectory() && !lstat.stat.isSymbolicLink()) {
    return MOD_INSTALL_STATUS.REAL_FOLDER;
  }

  const stat = safeStat(linkPath);
  if (!stat.exists || !stat.stat.isDirectory()) {
    return lstat.stat.isSymbolicLink()
      ? MOD_INSTALL_STATUS.BROKEN_LINK
      : MOD_INSTALL_STATUS.MISSING;
  }

  if (
    enabled &&
    loadTarget === MOD_LOAD_TARGET.CLIENT_SERVER &&
    trackedKeyNames &&
    trackedKeyNames.length > 0
  ) {
    const keysDir = path.join(installPath, 'keys');
    for (const keyName of trackedKeyNames) {
      if (!safeStat(path.join(keysDir, keyName)).exists) {
        return MOD_INSTALL_STATUS.KEY_MISSING;
      }
    }
  }

  return MOD_INSTALL_STATUS.INSTALLED;
}
