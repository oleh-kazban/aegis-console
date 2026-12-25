import { strToU8, type Zippable, zipSync } from 'fflate';

import { ServiceError } from '@aegis/module-api/server';

export const VALID_MANIFEST = {
  schemaVersion: 1,
  id: 'testmap',
  displayName: 'Test Map',
  worldNames: ['testmap', 'testmapgloom'],
  worldSizeMeters: 15360,
  tileSize: 256,
  minZoom: 0,
  maxZoom: 1,
  layers: [{ id: 'sat', label: 'Satellite', default: true }],
};

export const TILE_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46]);

export function manifestBytes(overrides: Record<string, unknown> = {}): Uint8Array {
  return strToU8(JSON.stringify({ ...VALID_MANIFEST, ...overrides }));
}

/** A minimal valid pack archive; `extra` entries are added (or replace the defaults). */
export function buildPackZip(
  extra: Zippable = {},
  manifest: Record<string, unknown> = {},
  level: 0 | 6 = 6,
): Buffer {
  return Buffer.from(
    zipSync(
      {
        'manifest.json': manifestBytes(manifest),
        'tiles/sat/0/0/0.webp': TILE_BYTES,
        ...extra,
      },
      { level },
    ),
  );
}

/**
 * Overwrites the declared uncompressed size of every entry whose name matches `nameFilter`,
 * in both the central directory and the local header (a hostile archive lies in both).
 */
export function forgeOriginalSize(
  zip: Buffer,
  nameFilter: (name: string) => boolean,
  size: number,
): Buffer {
  const out = Buffer.from(zip);
  for (let i = 0; i + 46 <= out.length; i++) {
    if (out.readUInt32LE(i) === 0x02014b50) {
      const nameLen = out.readUInt16LE(i + 28);
      const name = out.toString('utf8', i + 46, i + 46 + nameLen);
      if (nameFilter(name)) {
        out.writeUInt32LE(size, i + 24);
        const localAt = out.readUInt32LE(i + 42);
        out.writeUInt32LE(size, localAt + 22);
      }
    }
  }
  return out;
}

/**
 * Adds a central directory record named `name` that points at the last entry's local header,
 * so two records share one copy of the data. `name` must be as long as the last entry's name.
 */
export function shareLastLocalHeader(zip: Buffer, name: string): Buffer {
  const eocdAt = zip.length - 22;
  const cdAt = zip.readUInt32LE(eocdAt + 16);
  let lastAt = cdAt;
  for (let i = cdAt; i < eocdAt; i++) {
    if (zip.readUInt32LE(i) === 0x02014b50) lastAt = i;
  }
  const record = Buffer.from(zip.subarray(lastAt, eocdAt));
  record.write(name, 46, 'utf8');
  const eocd = Buffer.from(zip.subarray(eocdAt));
  eocd.writeUInt16LE(eocd.readUInt16LE(8) + 1, 8);
  eocd.writeUInt16LE(eocd.readUInt16LE(10) + 1, 10);
  eocd.writeUInt32LE(eocd.readUInt32LE(12) + record.length, 12);
  return Buffer.concat([zip.subarray(0, eocdAt), record, eocd]);
}

export function catchServiceError(fn: () => unknown): ServiceError {
  try {
    fn();
  } catch (err) {
    if (err instanceof ServiceError) return err;
    throw err;
  }
  throw new Error('expected a ServiceError, but nothing was thrown');
}
