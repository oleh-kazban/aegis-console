import path from 'node:path';

import { type DatabaseInstance, type Server, servers } from '@aegis/database';

import {
  resolveInstallDirectory,
  resolveProfileDirectory,
} from '../server/battleye-config.service';
import { ConfigStorageError } from '../server/config-atomic-writer';
import { safeRealpath } from '../server/server-path-safety';

export interface LogFolders {
  /** Real path of the existing profiles folder. */
  profilesDir: string | null;
  /** Where a restore may put profiles files (possibly not created yet); `null` when invalid. */
  profilesTarget: string | null;
  installDir: string | null;
  errors: string[];
}

/** `'idle'`: every writer is stopped. A date: the earliest running writer's start. `null`: unknown. */
export type FolderActivity = 'idle' | Date | null;

/** Validates each log folder on its own, so one bad folder does not stop work on the other. */
export function resolveLogFolders(
  server: Pick<Server, 'installPath' | 'profilePath'>,
  platform: NodeJS.Platform = process.platform,
): LogFolders {
  const errors = new Set<string>();
  const attempt = <T>(resolve: () => T): T | undefined => {
    try {
      return resolve();
    } catch (err) {
      if (!(err instanceof ConfigStorageError)) {
        throw err;
      }
      errors.add(err.message);
      return undefined;
    }
  };
  const installDir = attempt(() => resolveInstallDirectory(server, platform)) ?? null;
  const profiles = attempt(() => resolveProfileDirectory(server, platform));
  const missing = profiles === null && installDir !== null;
  return {
    profilesDir: profiles ?? null,
    profilesTarget: missing ? path.resolve(installDir, server.profilePath) : (profiles ?? null),
    installDir,
    errors: [...errors],
  };
}

type FolderWriter = Pick<
  Server,
  'id' | 'status' | 'installPath' | 'profilePath' | 'processStartedAt'
>;

/**
 * Who may be writing into each folder right now: `server` itself and every other record whose
 * install or profiles folder is that folder.
 */
export function logFolderActivity(
  db: DatabaseInstance['db'],
  server: FolderWriter,
  folders: Pick<LogFolders, 'profilesDir' | 'installDir'>,
  platform: NodeJS.Platform = process.platform,
): { profiles: FolderActivity; install: FolderActivity } {
  const normalize = (dir: string | null): string | null => {
    const real = dir && safeRealpath(dir);
    return real && platform === 'win32' ? real.toLowerCase() : real;
  };
  const profileOf = (row: FolderWriter): string | null => {
    try {
      return normalize(resolveProfileDirectory(row, platform));
    } catch {
      // An invalid profile path cannot point at a verified folder.
      return null;
    }
  };
  const others = db
    .select()
    .from(servers)
    .all()
    .filter(other => other.id !== server.id)
    .map(row => ({ row, dirs: [normalize(row.installPath), profileOf(row)] }));

  const activityOf = (folder: string | null): FolderActivity => {
    const target = normalize(folder);
    const sharing = target ? others.filter(other => other.dirs.includes(target)) : [];
    // A crashed (`failed`) server has no process left, so it counts as stopped.
    const running = [server, ...sharing.map(other => other.row)].filter(
      writer => writer.status !== 'stopped' && writer.status !== 'failed',
    );
    if (running.length === 0) {
      return 'idle';
    }
    const starts = running.flatMap(writer => writer.processStartedAt?.getTime() ?? []);
    return starts.length === running.length ? new Date(Math.min(...starts)) : null;
  };

  return { profiles: activityOf(folders.profilesDir), install: activityOf(folders.installDir) };
}
