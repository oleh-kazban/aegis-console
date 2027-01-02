import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

import { ZIP32_MAX_BYTES, ZIP32_MAX_ENTRIES } from '../archive/zip-reader';
import { writeZip } from '../archive/zip-writer';
import { isPathContainedWithin } from '../server/server-path-safety';

import { archiveEntryName, type DiscoveredLogFile } from './server-log-inventory';

/** Leaves out what a zip32 archive cannot hold; a skipped file stays in its folder. */
export function selectZip32Files(
  date: string,
  files: readonly DiscoveredLogFile[],
  maxBytes = ZIP32_MAX_BYTES,
  maxEntries = ZIP32_MAX_ENTRIES,
): { files: DiscoveredLogFile[]; errors: string[] } {
  const errors: string[] = [];
  const fitting = files.filter(file => {
    if (file.size <= maxBytes) {
      return true;
    }
    errors.push(`Skipped '${archiveEntryName(file)}': too large for a zip archive.`);
    return false;
  });
  const totalBytes = fitting.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > maxBytes || fitting.length > maxEntries) {
    errors.push(`Skipped the logs of ${date}: together they are too large for a zip archive.`);
    return { files: [], errors };
  }
  return { files: fitting, errors };
}

/**
 * Streams `files` into a temporary `.zip` inside `archiveDirReal`, flushes it to disk and renames
 * it to `finalFileName`. Removes the `.tmp` file on any failure so partial archives never linger.
 */
export async function writeDailyZipAtomic(
  archiveDirReal: string,
  finalFileName: string,
  files: readonly DiscoveredLogFile[],
  platform: NodeJS.Platform,
): Promise<{ finalPath: string; archiveBytes: number }> {
  const finalPath = path.join(archiveDirReal, finalFileName);
  const tmpPath = path.join(
    archiveDirReal,
    `.${finalFileName}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );

  if (
    !isPathContainedWithin(finalPath, archiveDirReal, platform) ||
    !isPathContainedWithin(tmpPath, archiveDirReal, platform)
  ) {
    throw new Error('Archive target path escaped the archive directory.');
  }

  try {
    let archiveBytes = 0;
    const handle = await open(tmpPath, 'wx');
    try {
      await writeZip(
        handle,
        files.map(file => ({
          name: archiveEntryName(file),
          modifiedAt: file.modifiedAt,
          chunks: () => createReadStream(file.path),
        })),
      );
      await handle.sync();
      archiveBytes = (await handle.stat()).size;
    } finally {
      await handle.close();
    }
    if (archiveBytes <= 0) {
      throw new Error(`Archive '${finalFileName}' produced an empty file.`);
    }

    await rename(tmpPath, finalPath);
    return { finalPath, archiveBytes };
  } catch (err) {
    await unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}
