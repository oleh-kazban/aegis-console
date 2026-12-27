import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import { z } from 'zod';

import { openZipEntry, readZipEntries } from '../archive/zip-reader';
import { writeZip, type ZipSource } from '../archive/zip-writer';
import { ServiceError } from '../service-error';

import { type BackupFile, type BackupSources, unreadable } from './backup-sources';

export const BACKUP_MANIFEST_NAME = 'aegis-manifest.json';
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupManifest {
  formatVersion: number;
  serverId: string;
  serverName: string;
  mission: string;
  missions: string[];
  profiles: string;
  createdAt: string;
  directories: string[];
  files: { name: string; size: number; sha256: string }[];
}

/** A manifest read back from an archive is untrusted input. */
export const backupManifestSchema: z.ZodType<BackupManifest> = z.object({
  formatVersion: z.number(),
  serverId: z.string(),
  serverName: z.string(),
  mission: z.string(),
  missions: z.array(z.string()),
  profiles: z.string(),
  createdAt: z.string(),
  directories: z.array(z.string()),
  files: z.array(
    z.object({
      name: z.string(),
      size: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
});

export type BackupManifestHeader = Omit<
  BackupManifest,
  'directories' | 'files' | 'mission' | 'missions' | 'profiles'
>;

interface StepOptions {
  signal: AbortSignal;
  onBytes: (bytes: number) => void;
}

function changed(name: string): ServiceError {
  return new ServiceError(
    409,
    'SERVER_BACKUP_FILES_CHANGED',
    `'${name}' changed while the backup was running.`,
    { params: { path: name } },
  );
}

function verifyFailed(detail: string): ServiceError {
  return new ServiceError(
    500,
    'SERVER_BACKUP_VERIFY_FAILED',
    `The archive failed verification: ${detail}`,
  );
}

/** Writes the files and their manifest to a new file at `archivePath` and flushes it to disk. */
export async function writeBackupArchive(
  archivePath: string,
  sources: BackupSources,
  header: BackupManifestHeader,
  { signal, onBytes }: StepOptions,
): Promise<BackupManifest> {
  const { directories, mission, missions, profiles } = sources;
  const manifest: BackupManifest = {
    ...header,
    mission,
    missions,
    profiles,
    directories,
    files: [],
  };

  const readFileChunks = async function* (file: BackupFile): AsyncIterable<Buffer> {
    const hash = crypto.createHash('sha256');
    let size = 0;
    try {
      for await (const chunk of createReadStream(file.path)) {
        signal.throwIfAborted();
        const data = chunk as Buffer;
        size += data.length;
        hash.update(data);
        onBytes(data.length);
        yield data;
      }
    } catch (err) {
      signal.throwIfAborted();
      throw unreadable(file.name, err);
    }
    if (size !== file.size) throw changed(file.name);
    manifest.files.push({ name: file.name, size, sha256: hash.digest('hex') });
  };

  const entries: ZipSource[] = sources.files.map(file => ({
    name: file.name,
    modifiedAt: new Date(file.mtimeMs),
    chunks: () => readFileChunks(file),
  }));
  entries.push({
    name: BACKUP_MANIFEST_NAME,
    modifiedAt: new Date(header.createdAt),
    // Read last, when every hash is known.
    chunks: () => [Buffer.from(JSON.stringify(manifest))],
  });

  const handle = await open(archivePath, 'wx', 0o600);
  try {
    await writeZip(handle, entries);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return manifest;
}

/** Reads the finished archive back and compares every entry with the manifest. */
export async function verifyBackupArchive(
  archivePath: string,
  manifest: BackupManifest,
  { signal, onBytes }: StepOptions,
): Promise<void> {
  const archive = await open(archivePath, 'r');
  try {
    const entries = await readZipEntries(archive);
    const expected = new Map(manifest.files.map(file => [file.name, file]));
    expected.set(BACKUP_MANIFEST_NAME, {
      name: BACKUP_MANIFEST_NAME,
      ...digest(Buffer.from(JSON.stringify(manifest))),
    });

    for (const entry of entries) {
      const file = expected.get(entry.name);
      if (!file) throw verifyFailed(`unexpected entry '${entry.name}'.`);
      expected.delete(entry.name);

      const hash = crypto.createHash('sha256');
      let size = 0;
      let checksum = 0;
      const { source, inflate } = await openZipEntry(archive, archivePath, entry);
      await pipeline(
        source,
        inflate,
        async (chunks: AsyncIterable<Buffer>) => {
          for await (const chunk of chunks) {
            size += chunk.length;
            hash.update(chunk);
            checksum = crc32(chunk, checksum);
            onBytes(chunk.length);
          }
        },
        { signal },
      );
      // Unzip tools trust the archive's own size and CRC, so those must hold too.
      const intact = size === entry.size && checksum === entry.crc32;
      if (!intact || size !== file.size || hash.digest('hex') !== file.sha256) {
        throw verifyFailed(`'${entry.name}' does not match.`);
      }
    }
    if (expected.size > 0) {
      throw verifyFailed(`${expected.size} entries are missing.`);
    }
  } catch (err) {
    signal.throwIfAborted();
    if (err instanceof ServiceError) throw err;
    throw verifyFailed(err instanceof Error ? err.message : 'it cannot be read.');
  } finally {
    await archive.close();
  }
}

function digest(data: Buffer): { size: number; sha256: string } {
  return { size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
}
