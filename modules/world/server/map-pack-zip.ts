import { unzipSync } from 'fflate';

import { ServiceError } from '@aegis/module-api/server';

export const TILE_ENTRY_RE =
  /^tiles\/([a-z0-9][a-z0-9_-]{0,31})\/(\d{1,2})\/(\d{1,4})\/(\d{1,4})\.webp$/;
const MAX_IMPORT_ENTRIES = 60_000;
const MAX_JSON_ENTRY_BYTES = 5 * 1024 * 1024;
const MAX_TILE_ENTRY_BYTES = 4 * 1024 * 1024;
// Deflate output of incompressible data is slightly larger than its input.
const DEFLATE_OVERHEAD_BYTES = 64 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 200;

function normaliseZipEntryPath(rawPath: string): string | null {
  if (rawPath.includes('\0') || rawPath.includes('\\')) return null;
  const trimmed = rawPath.replace(/^\/+/, '');
  if (trimmed.length === 0 || trimmed.endsWith('/')) return '';
  const segments = trimmed.split('/');
  if (segments.some(seg => seg === '' || seg === '.' || seg === '..')) {
    return null;
  }
  return segments.join('/');
}

export function unzipAndNormalizeEntries(zipBuffer: Buffer): Map<string, Uint8Array> {
  if (zipBuffer.length === 0) {
    throw new ServiceError(400, 'MAP_PACK_INVALID', 'Uploaded map pack archive is empty.');
  }

  let rejection: ServiceError | null = null;
  const reject = (message: string): false => {
    rejection ??= new ServiceError(400, 'MAP_PACK_INVALID', message);
    return false;
  };
  let seen = 0;
  let totalBytes = 0;
  let storedBytes = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(
      new Uint8Array(zipBuffer.buffer, zipBuffer.byteOffset, zipBuffer.byteLength),
      {
        // Runs before inflation, so oversize entries are never decompressed.
        filter: ({ name, compression, size, originalSize }) => {
          if (rejection) return false;
          seen += 1;
          if (seen > MAX_IMPORT_ENTRIES) {
            return reject(
              `Map pack archive exceeds the maximum entry limit (${MAX_IMPORT_ENTRIES}).`,
            );
          }
          const normalized = normaliseZipEntryPath(name);
          if (normalized === null) {
            return reject(`Unsafe path detected inside map pack archive: "${name}".`);
          }
          const isJson = normalized === 'manifest.json' || normalized === 'landmarks.json';
          if (!isJson && !TILE_ENTRY_RE.test(normalized)) return false;
          const maxBytes = isJson ? MAX_JSON_ENTRY_BYTES : MAX_TILE_ENTRY_BYTES;
          // fflate inflates all `size` bytes, whatever `originalSize` claims.
          if (originalSize > maxBytes || size > maxBytes + DEFLATE_OVERHEAD_BYTES) {
            return reject('Map pack archive contains an entry that is too large.');
          }
          // fflate copies `size` bytes of a stored entry and ignores `originalSize`.
          if (compression === 0 && size !== originalSize) {
            return reject('Map pack archive contains an entry with inconsistent sizes.');
          }
          // Entries that share data would be read once per directory record.
          storedBytes += size;
          if (storedBytes > zipBuffer.length) {
            return reject('Map pack archive contains overlapping entries.');
          }
          totalBytes += originalSize;
          if (totalBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
            return reject('Map pack archive is too large when uncompressed.');
          }
          if (originalSize > size * MAX_COMPRESSION_RATIO) {
            return reject('Map pack archive has a suspicious compression ratio.');
          }
          return true;
        },
      },
    );
  } catch {
    throw new ServiceError(400, 'MAP_PACK_INVALID', 'Uploaded file is not a valid ZIP archive.');
  }
  if (rejection) throw rejection;

  const entryNames = Object.keys(entries);

  const normalizedMap = new Map<string, Uint8Array>();
  for (const rawName of entryNames) {
    const normalized = normaliseZipEntryPath(rawName);
    /* v8 ignore if -- @preserve: unreachable, the unzip filter already rejects unsafe names */
    if (normalized === null) {
      throw new ServiceError(
        400,
        'MAP_PACK_INVALID',
        `Unsafe path detected inside map pack archive: "${rawName}".`,
      );
    }
    if (normalized.length > 0) {
      normalizedMap.set(normalized, entries[rawName]);
    }
  }
  return normalizedMap;
}
