import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';

import type { Server } from '@aegis/database';

import { resolveProfileDirectory } from '../server/battleye-config.service';
import { isPathContainedWithin } from '../server/server-path-safety';

import { listLogFiles } from './server-log';

const CHUNK_BYTES = 64 * 1024;
const MAX_INIT_SCRIPT_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;
// O_NONBLOCK: opening a FIFO must not hang. A flag the platform lacks is `undefined`, which adds 0.
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
// Anchored after the timestamp, so chat or player names quoting the text do not count.
const INIT_FINISHED = /^ *[\d:.]+ +\[CE\]\[Hive\] :: Init sequence finished\./m;
// The last line DayZ writes when it shuts down cleanly. Seen on Windows only (DSM-00421).
const CLEAN_SHUTDOWN = /(?:^|\n) *[\d:.]+ +--- Termination successfully completed ---\s*$/;
// The command line in the RPT header tells apart servers that share a profiles folder.
const HEADER_PORT = /^==.*?[\s"]-port=(\d+)/m;

/**
 * Whether the mission's `init.c` starts the loot economy, which is what writes the line above.
 * shortcut: a text match on init.c itself, not on files it includes; parse includes if a mission
 * that starts its hive elsewhere shows `running` too early.
 */
function missionStartsHive(server: Pick<Server, 'installPath' | 'missionPath'>): boolean {
  const mission = server.missionPath.trim();
  const relative = /[\\/]/.test(mission) ? mission : `mpmissions/${mission}`;
  try {
    const install = realpathSync(server.installPath);
    const script = realpathSync(
      path.resolve(install, relative.replace(/[\\/]+/g, path.sep), 'init.c'),
    );
    if (!isPathContainedWithin(script, install, process.platform)) {
      return false;
    }
    // Checked and read through one descriptor, so the file cannot be swapped in between.
    const fd = openSync(script, OPEN_FLAGS);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.size > MAX_INIT_SCRIPT_BYTES) {
        return false;
      }
      const code = readFileSync(fd, 'utf8').replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/.*/g, '');
      return /\bCreateHive\s*\(/.test(code);
    } finally {
      closeSync(fd);
    }
  } catch {
    // An unreadable mission falls back to the query answer alone.
    return false;
  }
}

/** The RPT of the run that started at `since` on `gamePort`, or `null` while there is none. */
async function findRunRpt(dir: string, since: Date, gamePort: number): Promise<string | null> {
  for (const file of await listLogFiles(dir)) {
    if (file.modifiedAt < since) {
      break; // Newest first: the rest are older still.
    }
    const handle = await open(file.path, OPEN_FLAGS);
    try {
      const header = Buffer.alloc(CHUNK_BYTES);
      const { bytesRead } = await handle.read(header, 0, header.length, 0);
      const port = HEADER_PORT.exec(header.toString('utf8', 0, bytesRead))?.[1];
      if (Number(port) === gamePort) {
        return file.path;
      }
    } finally {
      await handle.close();
    }
  }
  return null;
}

/**
 * DSM-00421: whether this run's RPT ends with DayZ's clean shutdown line. Call it with the row of
 * the run, before its process columns are cleared. Anything unreadable counts as not clean.
 */
export async function hasCleanShutdown(server: Server): Promise<boolean> {
  const since = server.processStartedAt;
  if (!since) return false;
  try {
    const dir = resolveProfileDirectory(server);
    const file = dir ? await findRunRpt(dir, since, server.gamePort) : null;
    if (!file) return false;
    const handle = await open(file, OPEN_FLAGS);
    try {
      const info = await handle.stat();
      if (!info.isFile()) return false;
      const buffer = Buffer.alloc(Math.min(info.size, CHUNK_BYTES));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, info.size - buffer.length);
      return CLEAN_SHUTDOWN.test(buffer.toString('utf8', 0, bytesRead));
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

/**
 * DSM-00365: a check, asked once the server answers its query port, of whether players can join.
 * For a mission with a hive that is when this run's RPT reports the finished init sequence; each
 * call reads only what was appended since the last one. `onError` is told about the first failure.
 */
export function createInitSequenceCheck(
  server: Server,
  onError: (error: unknown) => void,
): () => Promise<boolean> {
  const since = server.processStartedAt;
  if (!since || !missionStartsHive(server)) {
    return async () => true;
  }
  let file: string | null = null;
  let offset = 0;
  let reported = false;

  const scan = async (): Promise<boolean> => {
    if (!file) {
      const dir = resolveProfileDirectory(server);
      file = dir ? await findRunRpt(dir, since, server.gamePort) : null;
      if (!file) {
        return false;
      }
    }
    const handle = await open(file, OPEN_FLAGS);
    try {
      const buffer = Buffer.alloc(CHUNK_BYTES);
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
        // Up to the last complete line; a line longer than the buffer is passed over.
        const end =
          buffer.subarray(0, bytesRead).lastIndexOf(NEWLINE) + 1 ||
          (bytesRead === buffer.length ? bytesRead : 0);
        if (end === 0) {
          return false;
        }
        if (INIT_FINISHED.test(buffer.toString('utf8', 0, end))) {
          return true;
        }
        offset += end;
      }
    } finally {
      await handle.close();
    }
  };

  return () =>
    scan().catch((error: unknown) => {
      if (!reported) {
        reported = true;
        onError(error);
      }
      return false;
    });
}
