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
}

/** Server logs and crash dumps: large, and no player state. */
const PROFILE_LOG_PATTERN = /\.(rpt|adm|log|mdmp)$/i;
/** Short-lived files Aegis itself writes to test that a folder is writable. */
const PROBE_FILE_PREFIX = '.dsm_fs_probe_';
const OPTIONAL_CONFIG_FILES = ['ban.txt', 'whitelist.txt'];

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
): Promise<BackupSources> {
  const installReal = await realpath(server.installPath).catch(err => {
    throw unreadable(server.installPath, err);
  });
  const files = new Map<string, BackupFile>();
  const directories = new Set<string>();
  const toName = (target: string): string =>
    path.relative(installReal, target).split(path.sep).join('/');

  /** `logicalPath` is where the entry appears in the install folder, also behind a link. */
  async function visit(
    logicalPath: string,
    skip: RegExp | null,
    ancestors: ReadonlySet<string>,
  ): Promise<void> {
    const name = toName(logicalPath);
    let real: string;
    let info: Stats;
    try {
      const own = await lstat(logicalPath);
      real = await realpath(logicalPath);
      info = own.isSymbolicLink() ? await stat(real) : own;
    } catch (err) {
      throw unreadable(name, err);
    }
    if (!isPathContainedWithin(real, installReal, platform)) {
      throw new ServiceError(
        422,
        'SERVER_BACKUP_UNSAFE_LINK',
        `'${name}' points outside the install folder.`,
        { params: { path: name } },
      );
    }

    if (info.isFile()) {
      if (!skip?.test(logicalPath)) {
        files.set(name, { name, path: real, size: info.size, mtimeMs: info.mtimeMs });
      }
      return;
    }
    if (!info.isDirectory()) {
      throw unreadable(name, new Error('It is not a file or a folder.'));
    }
    // A link back to a parent folder is already being read.
    if (ancestors.has(real)) return;
    directories.add(name);
    const children = await readdir(logicalPath).catch(err => {
      throw unreadable(name, err);
    });
    const next = new Set(ancestors).add(real);
    for (const child of children.sort((a, b) => a.localeCompare(b))) {
      if (child.startsWith(PROBE_FILE_PREFIX)) continue;
      await visit(path.join(logicalPath, child), skip, next);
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

  // serverDZ.cfg, the mission it names and the profiles are required; `visit` throws when missing.
  await visit(path.join(installReal, 'serverDZ.cfg'), null, new Set());
  const mission = `mpmissions/${readMissionTemplate(installReal, platform)}`;
  await visit(within(mission), null, new Set());
  // The record can lag behind an edited serverDZ.cfg: keep the recorded mission too.
  const recorded = within(server.missionPath);
  const missions = [mission];
  if (
    (await exists(recorded)) &&
    (await folderKey(recorded)) !== (await folderKey(within(mission)))
  ) {
    missions.push(toName(recorded));
    await visit(recorded, null, new Set());
  }
  for (const fileName of OPTIONAL_CONFIG_FILES) {
    const target = path.join(installReal, fileName);
    if (await exists(target)) await visit(target, null, new Set());
  }
  // Includes the BattlEye folder, which lives inside the profile folder.
  const profiles = within(server.profilePath);
  await visit(profiles, PROFILE_LOG_PATTERN, new Set());

  return {
    files: [...files.values()],
    directories: [...directories],
    mission,
    missions,
    profiles: toName(profiles),
  };
}

function readMissionTemplate(installReal: string, platform: NodeJS.Platform): string {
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
