import type { Stats } from 'node:fs';
import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import type { Server } from '@aegis/database';
import { analyzeServerConfig, extractProjection } from '@aegis/dayz-config';

import { readServerDzConfig } from '../server/server-dz-config.service';
import { isPathContainedWithin } from '../server/server-path-safety';
import { ServiceError } from '../service-error';

export interface BackupFile {
  /** Path inside the archive, relative to the install folder, with `/` separators. */
  name: string;
  path: string;
  size: number;
  mtimeMs: number;
}

export interface BackupSources {
  files: BackupFile[];
  /** Kept in the manifest, so a restore can recreate empty folders. */
  directories: string[];
  /** The mission `serverDZ.cfg` names, which is the one DayZ loads. */
  mission: string;
  /** Every mission folder in the archive: `mission` first, then the recorded one if different. */
  missions: string[];
  profiles: string;
  /** Profile logs and crash dumps: not archived, and carried over by a restore. */
  excluded: BackupFile[];
}

export interface ScanOptions {
  /** Further mission folders to include, when they exist. */
  extraMissions?: readonly string[];
  /** For a safety backup of a broken server: what is missing is skipped, not an error. */
  allowMissing?: boolean;
}

/** Server logs and crash dumps: large, and no player state. */
const PROFILE_LOG_PATTERN = /\.(rpt|adm|log|mdmp)$/i;
/** Short-lived files Aegis itself writes to test that a folder is writable. */
const PROBE_FILE_PREFIX = '.dsm_fs_probe_';
const OPTIONAL_CONFIG_FILES = ['ban.txt', 'whitelist.txt'];

/** A probe can vanish meanwhile. A link with its name is refused like any other. */
const isProbeFile = async (target: string, name: string): Promise<boolean> =>
  name.startsWith(PROBE_FILE_PREFIX) && !(await lstat(target).catch(() => null))?.isSymbolicLink();

export function unreadable(name: string, cause: unknown): ServiceError {
  const reason = cause instanceof Error ? ` ${cause.message}` : '';
  return new ServiceError(500, 'SERVER_BACKUP_FILE_UNREADABLE', `Cannot read '${name}'.${reason}`, {
    params: { path: name },
  });
}

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * Lists everything a backup holds. Nothing is skipped silently: an unreadable entry, or a link
 * that leaves the install folder, throws.
 */
export async function scanBackupSources(
  server: Pick<Server, 'installPath' | 'profilePath' | 'missionPath'>,
  platform: NodeJS.Platform = process.platform,
  { extraMissions = [], allowMissing = false }: ScanOptions = {},
): Promise<BackupSources> {
  const installReal = await realpath(server.installPath).catch(err => {
    throw unreadable(server.installPath, err);
  });
  const files = new Map<string, BackupFile>();
  const directories = new Set<string>();
  const excluded: BackupFile[] = [];
  const toName = (target: string): string =>
    path.relative(installReal, target).split(path.sep).join('/');

  /**
   * `logicalPath` is where the entry appears in the install folder, also behind a link. `nested`
   * entries lie inside a mission or profile folder, where a link cannot be backed up.
   */
  async function visit(logicalPath: string, skip: RegExp | null, nested = false): Promise<void> {
    const name = toName(logicalPath);
    let real: string | null;
    let info: Stats;
    let isLink: boolean;
    try {
      const own = await lstat(logicalPath);
      isLink = own.isSymbolicLink();
      real = await realpath(logicalPath).catch(err => {
        // A nested link that leads nowhere is still refused as a link.
        if (nested && isLink) return null;
        throw err;
      });
      info = isLink && real !== null ? await stat(real) : own;
    } catch (err) {
      throw unreadable(name, err);
    }
    if (real !== null && !isPathContainedWithin(real, installReal, platform)) {
      throw new ServiceError(
        422,
        'SERVER_BACKUP_UNSAFE_LINK',
        `'${name}' points outside the install folder.`,
        { params: { path: name } },
      );
    }
    if (real === null || (nested && isLink)) {
      throw new ServiceError(
        422,
        'SERVER_BACKUP_NESTED_LINK',
        `'${name}' is a link. A backup cannot hold links inside a mission or profile folder.`,
        { params: { path: name } },
      );
    }

    if (info.isFile()) {
      const file = { name, path: real, size: info.size, mtimeMs: info.mtimeMs };
      if (skip?.test(logicalPath)) excluded.push(file);
      else files.set(name, file);
      return;
    }
    if (!info.isDirectory()) {
      throw unreadable(name, new Error('It is not a file or a folder.'));
    }
    directories.add(name);
    const children = await readdir(logicalPath).catch(err => {
      throw unreadable(name, err);
    });
    for (const child of children.sort((a, b) => a.localeCompare(b))) {
      const target = path.join(logicalPath, child);
      if (!(await isProbeFile(target, child))) await visit(target, skip, true);
    }
  }

  const within = (relative: string): string => {
    const target = path.resolve(installReal, relative.replace(/\\/g, '/'));
    if (target === installReal || !isPathContainedWithin(target, installReal, platform)) {
      throw new ServiceError(
        422,
        'SERVER_BACKUP_UNSAFE_LINK',
        `'${relative}' is not a folder inside the install folder.`,
        { params: { path: relative } },
      );
    }
    return target;
  };

  const folderKey = async (target: string): Promise<string> => {
    const real = await realpath(target).catch(err => {
      throw unreadable(toName(target), err);
    });
    return platform === 'win32' ? real.toLowerCase() : real;
  };

  const exists = async (target: string): Promise<boolean> =>
    lstat(target).then(
      () => true,
      err => {
        if (isMissing(err)) return false;
        throw unreadable(toName(target), err);
      },
    );

  /** Visits a folder or file the backup requires; `allowMissing` skips one that is not there. */
  const include = async (target: string, skip: RegExp | null = null): Promise<boolean> => {
    if (allowMissing && !(await exists(target))) return false;
    await visit(target, skip);
    return true;
  };

  // serverDZ.cfg, the mission it names and the profiles are required; `visit` throws when missing.
  await include(path.join(installReal, 'serverDZ.cfg'));
  let mission = '';
  try {
    mission = `mpmissions/${readMissionTemplate(installReal, platform)}`;
  } catch (err) {
    if (!allowMissing) throw err;
  }
  const missions: string[] = [];
  const keys = new Set<string>();
  const addMission = async (name: string, target: string): Promise<void> => {
    if (!(await exists(target))) return;
    const key = await folderKey(target);
    if (keys.has(key)) return;
    keys.add(key);
    missions.push(name);
    await visit(target, null);
  };
  if (mission) {
    if (!allowMissing && !(await exists(within(mission)))) {
      await visit(within(mission), null);
    }
    await addMission(mission, within(mission));
  }
  // The record can lag behind an edited serverDZ.cfg: keep the recorded mission too.
  for (const relative of [server.missionPath, ...extraMissions]) {
    const target = within(relative);
    await addMission(toName(target), target);
  }
  for (const fileName of OPTIONAL_CONFIG_FILES) {
    const target = path.join(installReal, fileName);
    if (await exists(target)) await visit(target, null);
  }
  // Includes the BattlEye folder, which lives inside the profile folder.
  const profiles = within(server.profilePath);
  await include(profiles, PROFILE_LOG_PATTERN);

  return {
    files: [...files.values()],
    directories: [...directories],
    mission,
    missions,
    profiles: toName(profiles),
    excluded,
  };
}

export function readMissionTemplate(installReal: string, platform: NodeJS.Platform): string {
  try {
    const config = readServerDzConfig(installReal, platform);
    const template =
      config && extractProjection(analyzeServerConfig(config.lf).document).missionTemplate;
    if (template) return template;
  } catch (err) {
    throw unreadable('serverDZ.cfg', err);
  }
  throw unreadable('serverDZ.cfg', new Error('It names no mission template.'));
}

/** First file that was added, removed or changed between two scans, or `null`. */
export function findChangedFile(before: BackupSources, after: BackupSources): string | null {
  const remaining = new Map(before.files.map(file => [file.name, file]));
  for (const file of after.files) {
    const old = remaining.get(file.name);
    if (!old || old.size !== file.size || old.mtimeMs !== file.mtimeMs) return file.name;
    remaining.delete(file.name);
  }
  return remaining.keys().next().value ?? null;
}
