import { strToU8, zipSync } from 'fflate';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildPackZip,
  catchServiceError,
  forgeOriginalSize,
  manifestBytes,
  shareLastLocalHeader,
  TILE_BYTES,
} from './__fixtures__/map-pack-zip';
import { MapPackService } from './map-pack.service';

describe('MapPackService.importPackZip validation', () => {
  let rootDir: string;
  let service: MapPackService;

  beforeEach(() => {
    rootDir = mkdtempSync(path.join(tmpdir(), 'aegis-mappack-imp-'));
    service = new MapPackService(rootDir);
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(rootDir, { recursive: true, force: true });
  });

  const INVALID = { statusCode: 400, errorCode: 'MAP_PACK_INVALID' };

  /** Runs the import, expects a ServiceError, and checks that no folder was left behind. */
  const rejected = (zip: Buffer) => {
    const { statusCode, errorCode, message } = catchServiceError(() => service.importPackZip(zip));
    expect(readdirSync(rootDir)).toEqual([]);
    return { statusCode, errorCode, message };
  };

  it('rejects an empty buffer', () => {
    expect(rejected(Buffer.alloc(0))).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/empty/i),
    });
  });

  it('rejects bytes that are not a zip archive', () => {
    expect(rejected(Buffer.from('this is not a zip archive at all'))).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/not a valid ZIP/i),
    });
  });

  it.each([
    ['a parent traversal', '../evil.txt'],
    ['a nested parent traversal', 'tiles/../../evil.txt'],
    ['a backslash separator', 'tiles\\sat\\0\\0\\0.webp'],
    ['a NUL byte', 'tiles/sat/0/0/0\0.webp'],
    ['an empty segment', 'tiles//sat/0/0/0.webp'],
    ['a dot segment', 'tiles/./sat/0/0/0.webp'],
  ])('rejects an entry with %s', (_label, name) => {
    expect(rejected(buildPackZip({ [name]: strToU8('x') }))).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/Unsafe path/),
    });
  });

  it('rejects an archive with more than 60000 entries', () => {
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i < 60_001; i++) files[`junk/${i}.txt`] = new Uint8Array(0);
    expect(rejected(Buffer.from(zipSync(files, { level: 0 })))).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/entry limit/),
    });
  });

  it('accepts an archive at exactly the entry limit minus the required files', () => {
    const files: Record<string, Uint8Array> = {
      'manifest.json': manifestBytes(),
      'tiles/sat/0/0/0.webp': TILE_BYTES,
    };
    for (let i = 0; i < 59_998; i++) files[`junk/${i}.txt`] = new Uint8Array(0);
    const result = service.importPackZip(Buffer.from(zipSync(files, { level: 0 })));
    expect(result.tilesCount).toBe(1);
  });

  it('rejects a tile whose declared size is above 4 MiB', () => {
    const zip = forgeOriginalSize(
      buildPackZip({}, {}, 0),
      n => n.endsWith('.webp'),
      4 * 1024 * 1024 + 1,
    );
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/too large/),
    });
  });

  it('rejects a json entry whose declared size is above 5 MiB', () => {
    const zip = forgeOriginalSize(
      buildPackZip({ 'landmarks.json': strToU8('[]') }, {}, 0),
      n => n === 'landmarks.json',
      5 * 1024 * 1024 + 1,
    );
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/too large/),
    });
  });

  // Slow by nature: fflate allocates each accepted entry's declared 4 MiB, 2 GiB in all.
  it('rejects an archive that declares more than 2 GiB uncompressed in total', () => {
    const files: Record<string, Uint8Array> = { 'manifest.json': manifestBytes() };
    // Incompressible 22 KiB tiles keep the forged 4 MiB ratio (about 186) under the ratio limit.
    const tile = randomBytes(22 * 1024);
    for (let i = 0; i < 513; i++) files[`tiles/sat/1/${i}/0.webp`] = tile;
    const zip = forgeOriginalSize(
      Buffer.from(zipSync(files, { level: 1 })),
      n => n.endsWith('.webp'),
      4 * 1024 * 1024,
    );
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/too large when uncompressed/),
    });
  }, 60_000);

  it.each([
    ['larger', TILE_BYTES.length - 1],
    ['smaller', TILE_BYTES.length + 1],
  ])('rejects a stored entry %s than its declared uncompressed size', (_label, declared) => {
    const zip = forgeOriginalSize(buildPackZip({}, {}, 0), n => n.endsWith('.webp'), declared);
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/inconsistent sizes/),
    });
  });

  it('rejects two directory records that share one local header', () => {
    const zip = shareLastLocalHeader(
      buildPackZip({ 'tiles/sat/1/0/0.webp': randomBytes(100 * 1024) }, {}, 0),
      'tiles/sat/1/1/0.webp',
    );
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/overlapping entries/),
    });
  });

  it('rejects a deflated entry whose compressed size is above 4 MiB plus 64 KiB', () => {
    const zip = forgeOriginalSize(
      buildPackZip({ 'tiles/sat/1/0/0.webp': randomBytes(4 * 1024 * 1024 + 70 * 1024) }),
      n => n === 'tiles/sat/1/0/0.webp',
      4 * 1024 * 1024,
    );
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/too large/),
    });
  });

  it('imports an incompressible tile of exactly 4 MiB', () => {
    const tile = randomBytes(4 * 1024 * 1024);
    const result = service.importPackZip(buildPackZip({ 'tiles/sat/0/0/0.webp': tile }));

    expect(result.tilesCount).toBe(1);
    const written = service.readTile({ mapId: 'testmap', layer: 'sat', z: 0, x: 0, y: 0 });
    expect(written.equals(tile)).toBe(true);
  });

  it('rejects a compression ratio above 200', () => {
    const bomb = new Uint8Array(1024 * 1024); // 1 MiB of zeros deflates to about 1 KiB
    expect(rejected(buildPackZip({ 'tiles/sat/0/0/0.webp': bomb }))).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/compression ratio/),
    });
  });

  it('never inflates an entry past its declared size when the declared size is forged small', () => {
    const payload = new Uint8Array(3 * 1024 * 1024); // real size far above the forged 64 bytes
    const zip = forgeOriginalSize(
      buildPackZip({ 'tiles/sat/0/0/0.webp': payload }),
      n => n.endsWith('.webp'),
      64,
    );

    let imported = false;
    try {
      service.importPackZip(zip);
      imported = true;
    } catch (err) {
      expect(
        catchServiceError(() => {
          throw err;
        }).errorCode,
      ).toBe('MAP_PACK_INVALID');
    }
    if (imported) {
      const written = readFileSync(
        path.join(rootDir, 'testmap', 'tiles', 'sat', '0', '0', '0.webp'),
      );
      expect(written.length).toBeLessThanOrEqual(64);
    }
  });

  it('rejects an archive without manifest.json', () => {
    const zip = Buffer.from(zipSync({ 'tiles/sat/0/0/0.webp': TILE_BYTES }));
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/missing manifest\.json/),
    });
  });

  it('rejects a manifest that is not valid JSON', () => {
    const bad = rejected(buildPackZip({ 'manifest.json': strToU8('{nope') }));
    expect(bad).toMatchObject({ ...INVALID, message: expect.stringMatching(/not valid JSON/) });
  });

  it.each(['con', 'nul', 'com1', 'lpt9', '../x', 'a/b', 'A'])(
    'rejects a manifest with the unsafe pack id %j',
    id => {
      expect(rejected(buildPackZip({}, { id }))).toMatchObject({
        ...INVALID,
        message: expect.stringMatching(/Invalid manifest\.json/),
      });
    },
  );

  it('rejects a layer id that is a Windows device name', () => {
    expect(rejected(buildPackZip({}, { layers: [{ id: 'nul', label: 'x' }] }))).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/Invalid manifest/),
    });
  });

  it('rejects invalid landmarks.json content', () => {
    const notJson = rejected(buildPackZip({ 'landmarks.json': strToU8('{nope') }));
    expect(notJson).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/landmarks\.json is not valid/),
    });
    const badShape = rejected(buildPackZip({ 'landmarks.json': strToU8('[{"id":1}]') }));
    expect(badShape).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/failed validation/),
    });
  });

  it.each([
    ['a layer the manifest does not declare', 'tiles/other/0/0/0.webp'],
    ['a zoom outside the manifest range', 'tiles/sat/5/0/0.webp'],
  ])('rejects an archive whose only tile uses %s', (_label, tile) => {
    const zip = Buffer.from(zipSync({ 'manifest.json': manifestBytes(), [tile]: TILE_BYTES }));
    expect(rejected(zip)).toMatchObject({
      ...INVALID,
      message: expect.stringMatching(/does not contain any WebP tiles/),
    });
  });

  it('ignores files that are neither the manifest, the landmarks nor a tile', () => {
    const result = service.importPackZip(buildPackZip({ 'README.txt': strToU8('hi') }));
    expect(result.tilesCount).toBe(1);
    expect(readdirSync(path.join(rootDir, 'testmap')).sort()).toEqual(['manifest.json', 'tiles']);
  });

  it('stamps a fresh generatedAt on every import, ignoring the one in the archive', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const first = service.importPackZip(buildPackZip({}, { generatedAt: '1999-01-01T00:00:00Z' }));
    vi.setSystemTime(new Date('2026-01-02T00:00:00.000Z'));
    const second = service.importPackZip(buildPackZip({}, { generatedAt: '1999-01-01T00:00:00Z' }));

    expect(first.map.generatedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(second.map.generatedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(service.getPack('testmap').generatedAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('imports only the tiles inside the manifest layers and zoom range, and counts landmarks', () => {
    const result = service.importPackZip(
      buildPackZip({
        'landmarks.json': strToU8(
          JSON.stringify([{ id: 'a', name: 'A', type: 'City', x: 1, z: 2 }]),
        ),
        'tiles/sat/1/0/0.webp': TILE_BYTES,
        'tiles/sat/2/0/0.webp': TILE_BYTES,
        'tiles/other/0/0/0.webp': TILE_BYTES,
      }),
    );
    expect(result.tilesCount).toBe(2);
    expect(result.landmarksCount).toBe(1);
    expect(readdirSync(path.join(rootDir, 'testmap', 'tiles'))).toEqual(['sat']);
    expect(readdirSync(path.join(rootDir, 'testmap', 'tiles', 'sat')).sort()).toEqual(['0', '1']);
  });
});
