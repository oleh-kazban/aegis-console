import { createReadStream } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { PassThrough, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createInflateRaw } from 'node:zlib';

/** fflate writes no ZIP64 records. The margin below 4 GiB covers headers and deflate expansion. */
export const ZIP32_MAX_BYTES = 0xffff_ffff - 64 * 1024 * 1024;
export const ZIP32_MAX_ENTRIES = 0xfffe;

const END_OF_DIRECTORY_SIGNATURE = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const END_OF_DIRECTORY_BYTES = 22;
const MAX_ZIP_COMMENT_BYTES = 0xffff;
const DIRECTORY_RECORD_SIGNATURE = 0x02014b50;
const DIRECTORY_RECORD_BYTES = 46;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const LOCAL_HEADER_BYTES = 30;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

export class ZipArchiveInvalidError extends Error {
  constructor(message = 'The archive is damaged or not a supported zip file.') {
    super(message);
    this.name = 'ZipArchiveInvalidError';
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

export async function readExact(
  handle: FileHandle,
  position: number,
  length: number,
): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) {
    throw new ZipArchiveInvalidError();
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
    throw new ZipArchiveInvalidError();
  }
  const end = {
    count: tail.readUInt16LE(at + 10),
    size: tail.readUInt32LE(at + 12),
    offset: tail.readUInt32LE(at + 16),
  };
  if (end.offset + end.size > fileBytes) {
    throw new ZipArchiveInvalidError();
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
      throw new ZipArchiveInvalidError();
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

/** The entry's bytes as a stream, inflated. The caller checks size and checksum. */
export async function openZipEntry(
  archive: FileHandle,
  archivePath: string,
  entry: ZipEntryInfo,
): Promise<{ source: Readable; inflate: PassThrough | ReturnType<typeof createInflateRaw> }> {
  const header = await readExact(archive, entry.localHeaderOffset, LOCAL_HEADER_BYTES);
  if (
    header.readUInt32LE(0) !== LOCAL_HEADER_SIGNATURE ||
    (entry.method !== METHOD_STORED && entry.method !== METHOD_DEFLATE)
  ) {
    throw new ZipArchiveInvalidError();
  }
  const start =
    entry.localHeaderOffset +
    LOCAL_HEADER_BYTES +
    header.readUInt16LE(26) +
    header.readUInt16LE(28);
  return {
    source:
      entry.compressedSize === 0
        ? Readable.from([])
        : createReadStream(archivePath, { start, end: start + entry.compressedSize - 1 }),
    inflate: entry.method === METHOD_DEFLATE ? createInflateRaw() : new PassThrough(),
  };
}

/** Inflates one entry into a new file at `targetPath`, checking its size and checksum. */
export async function extractZipEntry(
  archive: FileHandle,
  archivePath: string,
  entry: ZipEntryInfo,
  { targetPath, onChunk }: { targetPath: string; onChunk?: (chunk: Buffer) => void },
): Promise<void> {
  const out = await open(targetPath, 'wx');
  try {
    // Opened after the target, so a failed open leaves no stream holding the archive.
    const { source, inflate } = await openZipEntry(archive, archivePath, entry);
    let size = 0;
    let checksum = 0;
    await pipeline(source, inflate, async (chunks: AsyncIterable<Buffer>) => {
      for await (const chunk of chunks) {
        size += chunk.length;
        if (size > entry.size) {
          throw new ZipArchiveInvalidError();
        }
        checksum = crc32(chunk, checksum);
        onChunk?.(chunk);
        await out.writeFile(chunk);
      }
    });
    if (size !== entry.size || checksum !== entry.crc32) {
      throw new ZipArchiveInvalidError();
    }
    await out.sync();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code?.startsWith('Z_')) {
      throw new ZipArchiveInvalidError();
    }
    throw err;
  } finally {
    await out.close();
  }
}
