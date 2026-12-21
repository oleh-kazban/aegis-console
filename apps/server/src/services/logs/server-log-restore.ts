import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  rename,
  unlink,
  utimes,
} from 'node:fs/promises';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createInflateRaw } from 'node:zlib';

import type { RestoreLogArchiveResponseDto } from '@aegis/api-contracts';

import { isPathContainedWithin, safeRealpath } from '../server/server-path-safety';

import {
  LogArchiveInvalidError,
  readExact,
  readZipEntries,
  ZIP32_MAX_BYTES,
  type ZipEntryInfo,
} from './server-log-archive-zip';
import { classifyProfileLogFile } from './server-log-inventory';

const ARCHIVE_DATE_EXTRACT = /^logs-(\d{4}-\d{2}-\d{2})(?:-\d+)?\.zip$/;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const LOCAL_HEADER_BYTES = 30;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
/** `link` error codes of file systems without hard links (exFAT, FAT, some mounts). */
const NO_HARD_LINK_CODES = ['EPERM', 'ENOTSUP', 'ENOSYS'];

export interface RestoreLogArchiveOptions {
  archivePath: string;
  archiveFileName: string;
  profilesDir: string;
  platform?: NodeJS.Platform;
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await lstat(filePath);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

/** Inflates one entry into a new file at `targetPath`, checking its size and checksum. */
async function extractEntry(
  archive: FileHandle,
  archivePath: string,
  entry: ZipEntryInfo,
  targetPath: string,
): Promise<void> {
  const header = await readExact(archive, entry.localHeaderOffset, LOCAL_HEADER_BYTES);
  if (
    header.readUInt32LE(0) !== LOCAL_HEADER_SIGNATURE ||
    (entry.method !== METHOD_STORED && entry.method !== METHOD_DEFLATE)
  ) {
    throw new LogArchiveInvalidError();
  }
  const start =
    entry.localHeaderOffset +
    LOCAL_HEADER_BYTES +
    header.readUInt16LE(26) +
    header.readUInt16LE(28);

  const out = await open(targetPath, 'wx');
  try {
    // Created after the target is open, so a failed open leaves no stream holding the archive.
    const source =
      entry.compressedSize === 0
        ? Readable.from([])
        : createReadStream(archivePath, { start, end: start + entry.compressedSize - 1 });
    let size = 0;
    let checksum = 0;
    await pipeline(
      source,
      entry.method === METHOD_DEFLATE ? createInflateRaw() : new PassThrough(),
      async (chunks: AsyncIterable<Buffer>) => {
        for await (const chunk of chunks) {
          size += chunk.length;
          if (size > entry.size) {
            throw new LogArchiveInvalidError();
          }
          checksum = crc32(chunk, checksum);
          await out.writeFile(chunk);
        }
      },
    );
    if (size !== entry.size || checksum !== entry.crc32) {
      throw new LogArchiveInvalidError();
    }
    await out.sync();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code?.startsWith('Z_')) {
      throw new LogArchiveInvalidError();
    }
    throw err;
  } finally {
    await out.close();
  }
}

/**
 * Moves `tmpPath` to `targetPath` without replacing a file. Without hard links it renames after an
 * existence check; the per-server lock keeps other restores and cleanups out of that gap.
 */
async function moveIntoPlace(tmpPath: string, targetPath: string): Promise<'restored' | 'skipped'> {
  try {
    await link(tmpPath, targetPath);
  } catch (err) {
    if (!NO_HARD_LINK_CODES.includes((err as NodeJS.ErrnoException).code ?? '')) {
      throw err;
    }
    if (await pathExists(targetPath)) {
      return 'skipped';
    }
    await rename(tmpPath, targetPath);
  }
  return 'restored';
}

/** Writes through a temp file and moves it into place, so a target is never partial or replaced. */
async function restoreEntry(params: {
  archive: FileHandle;
  archivePath: string;
  entry: ZipEntryInfo;
  targetPath: string;
  mtime: Date | null;
}): Promise<'restored' | 'skipped'> {
  if (await pathExists(params.targetPath)) {
    return 'skipped';
  }
  const tmpPath = path.join(
    path.dirname(params.targetPath),
    `.${params.entry.name}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await extractEntry(params.archive, params.archivePath, params.entry, tmpPath);
    if (params.mtime) {
      await utimes(tmpPath, params.mtime, params.mtime);
    }
    return await moveIntoPlace(tmpPath, params.targetPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      return 'skipped';
    }
    throw err;
  } finally {
    await unlink(tmpPath).catch(() => undefined);
  }
}

/**
 * Unpacks allowlisted DayZ log files from a `.zip` archive back into `profilesDir` without
 * overwriting existing files or deleting the archive. Restored files get the archive's date as
 * mtime so they never pass for the live log; a later cleanup may archive them again.
 */
export async function restoreLogArchive(
  options: RestoreLogArchiveOptions,
): Promise<RestoreLogArchiveResponseDto> {
  const platform = options.platform ?? process.platform;
  const archive = await open(options.archivePath, 'r');
  try {
    const entries = (await readZipEntries(archive)).filter(
      entry => classifyProfileLogFile(entry.name) !== null,
    );
    if (entries.reduce((sum, entry) => sum + entry.size, 0) > ZIP32_MAX_BYTES) {
      throw new LogArchiveInvalidError('The log archive is too large to restore.');
    }

    await mkdir(options.profilesDir, { recursive: true });
    const profilesReal = safeRealpath(options.profilesDir);
    if (!profilesReal) {
      throw new Error('Failed to resolve profiles directory for archive restore.');
    }

    const dateMatch = ARCHIVE_DATE_EXTRACT.exec(options.archiveFileName);
    const mtime = dateMatch ? new Date(`${dateMatch[1]}T12:00:00.000Z`) : null;
    const result = {
      fileName: options.archiveFileName,
      restoredFiles: 0,
      skippedExisting: 0,
      restoredBytes: 0,
    };

    for (const entry of entries) {
      const targetPath = path.join(profilesReal, entry.name);
      if (!isPathContainedWithin(targetPath, profilesReal, platform)) {
        continue;
      }
      const outcome = await restoreEntry({
        archive,
        archivePath: options.archivePath,
        entry,
        targetPath,
        mtime,
      });
      if (outcome === 'restored') {
        result.restoredFiles += 1;
        result.restoredBytes += entry.size;
      } else {
        result.skippedExisting += 1;
      }
    }
    return result;
  } finally {
    await archive.close();
  }
}
