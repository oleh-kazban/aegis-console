import { Zip, ZipDeflate } from 'fflate';
import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { type FileHandle, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

import { isPathContainedWithin } from '../server/server-path-safety';

import type { DiscoveredLogFile } from './server-log-inventory';

/** fflate writes no ZIP64 records. The margin below 4 GiB covers headers and deflate expansion. */
export const ZIP32_MAX_BYTES = 0xffff_ffff - 64 * 1024 * 1024;
export const ZIP32_MAX_ENTRIES = 0xfffe;

const ZIP_MIN_DATE = new Date(1980, 0, 1);
const ZIP_MAX_DATE = new Date(2099, 11, 31);

const END_OF_DIRECTORY_SIGNATURE = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const END_OF_DIRECTORY_BYTES = 22;
const MAX_ZIP_COMMENT_BYTES = 0xffff;
const DIRECTORY_RECORD_SIGNATURE = 0x02014b50;
const DIRECTORY_RECORD_BYTES = 46;

export class LogArchiveInvalidError extends Error {
  constructor(message = 'The log archive is damaged or not a supported zip file.') {
    super(message);
    this.name = 'LogArchiveInvalidError';
  }
}

export interface ZipEntryInfo {
  name: string;
  method: number;
  crc32: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
}

/** Leaves out what a zip32 archive cannot hold; a skipped file stays in `profiles/`. */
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
    errors.push(`Skipped '${file.name}': too large for a zip archive.`);
    return false;
  });
  const totalBytes = fitting.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > maxBytes || fitting.length > maxEntries) {
    errors.push(`Skipped the logs of ${date}: together they are too large for a zip archive.`);
    return { files: [], errors };
  }
  return { files: fitting, errors };
}

function clampZipDate(date: Date): Date {
  if (date < ZIP_MIN_DATE) {
    return ZIP_MIN_DATE;
  }
  return date > ZIP_MAX_DATE ? ZIP_MAX_DATE : date;
}

async function writeZip(handle: FileHandle, files: readonly DiscoveredLogFile[]): Promise<void> {
  const pending: Uint8Array[] = [];
  let zipError: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) {
      zipError = err;
    } else {
      pending.push(chunk);
    }
  });
  // fflate emits synchronously; writing after each push keeps memory bounded by one chunk.
  const flush = async (): Promise<void> => {
    if (zipError) {
      throw zipError;
    }
    for (const chunk of pending.splice(0)) {
      await handle.writeFile(chunk);
    }
  };

  for (const file of files) {
    const entry = new ZipDeflate(file.name, { level: 6 });
    entry.mtime = clampZipDate(file.modifiedAt);
    zip.add(entry);
    for await (const chunk of createReadStream(file.path)) {
      entry.push(chunk as Buffer, false);
      await flush();
    }
    entry.push(new Uint8Array(0), true);
    await flush();
  }
  zip.end();
  await flush();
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
      await writeZip(handle, files);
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

export async function readExact(
  handle: FileHandle,
  position: number,
  length: number,
): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) {
    throw new LogArchiveInvalidError();
  }
  return buffer;
}

async function readEndOfDirectory(
  handle: FileHandle,
): Promise<{ count: number; size: number; offset: number }> {
  const fileBytes = (await handle.stat()).size;
  const tailBytes = Math.min(fileBytes, END_OF_DIRECTORY_BYTES + MAX_ZIP_COMMENT_BYTES);
  const tail = await readExact(handle, fileBytes - tailBytes, tailBytes);
  const at = tail.lastIndexOf(END_OF_DIRECTORY_SIGNATURE);
  if (at < 0 || at + END_OF_DIRECTORY_BYTES > tail.length) {
    throw new LogArchiveInvalidError();
  }
  const end = {
    count: tail.readUInt16LE(at + 10),
    size: tail.readUInt32LE(at + 12),
    offset: tail.readUInt32LE(at + 16),
  };
  if (end.offset + end.size > fileBytes) {
    throw new LogArchiveInvalidError();
  }
  return end;
}

/** Entries of the zip central directory, which carries the real sizes of streamed entries. */
export async function readZipEntries(handle: FileHandle): Promise<ZipEntryInfo[]> {
  const end = await readEndOfDirectory(handle);
  const directory = await readExact(handle, end.offset, end.size);
  const entries: ZipEntryInfo[] = [];
  let at = 0;
  for (let index = 0; index < end.count; index += 1) {
    if (
      at + DIRECTORY_RECORD_BYTES > directory.length ||
      directory.readUInt32LE(at) !== DIRECTORY_RECORD_SIGNATURE
    ) {
      throw new LogArchiveInvalidError();
    }
    const nameEnd = at + DIRECTORY_RECORD_BYTES + directory.readUInt16LE(at + 28);
    entries.push({
      name: directory.toString('utf8', at + DIRECTORY_RECORD_BYTES, nameEnd),
      method: directory.readUInt16LE(at + 10),
      crc32: directory.readUInt32LE(at + 16),
      compressedSize: directory.readUInt32LE(at + 20),
      size: directory.readUInt32LE(at + 24),
      localHeaderOffset: directory.readUInt32LE(at + 42),
    });
    at = nameEnd + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  return entries;
}

/** Number of files in the archive, or `null` when it cannot be read. */
export async function countZipEntries(archivePath: string): Promise<number | null> {
  try {
    const handle = await open(archivePath, 'r');
    try {
      return (await readEndOfDirectory(handle)).count;
    } finally {
      await handle.close();
    }
  } catch {
    // A damaged or vanished archive must not fail the whole listing.
    return null;
  }
}
