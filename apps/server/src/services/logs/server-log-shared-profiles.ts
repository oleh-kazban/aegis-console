import { type DatabaseInstance, type Server, servers } from '@aegis/database';

import { resolveProfileDirectory } from '../server/battleye-config.service';
import { safeRealpath } from '../server/server-path-safety';

/**
 * Whether no server that writes into `profilesDir` can be running: `server` itself and every
 * other record that shares the directory are confirmed stopped.
 */
export function isProfilesDirIdle(
  db: DatabaseInstance['db'],
  server: Pick<Server, 'id' | 'status'>,
  profilesDir: string | null,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (server.status !== 'stopped') {
    return false;
  }
  const normalize = (dir: string | null): string | null => {
    const real = dir && safeRealpath(dir);
    return real && platform === 'win32' ? real.toLowerCase() : real;
  };
  const target = normalize(profilesDir);
  if (!target) {
    return true;
  }
  return db
    .select()
    .from(servers)
    .all()
    .every(other => {
      if (other.id === server.id || other.status === 'stopped') {
        return true;
      }
      try {
        return normalize(resolveProfileDirectory(other, platform)) !== target;
      } catch {
        // An invalid profile path cannot point at this verified directory.
        return true;
      }
    });
}
