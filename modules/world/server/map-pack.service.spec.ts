import { strToU8, zipSync } from 'fflate';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ServiceError } from '@aegis/module-api/server';

import { MapPackService } from './map-pack.service';

const VALID_MANIFEST = {
  schemaVersion: 1,
  id: 'chernarusplus',
  displayName: 'Chernarus+',
  worldNames: ['chernarusplus', 'chernarusplusgloom'],
  worldSizeMeters: 15360,
  tileSize: 256,
  minZoom: 0,
  maxZoom: 1,
  layers: [{ id: 'sat', label: 'Satellite', default: true }],
  source: { dayzVersion: '1.30.164484.93', dayzMinorVersion: '1.30' },
};

const SAMPLE_LANDMARKS = [
  { id: 'Settlement_Chernogorsk', name: 'Chernogorsk', type: 'Capital', x: 6778.6, z: 2321.8 },
];

describe('MapPackService', () => {
  let rootDir: string;
  let service: MapPackService;

  beforeEach(() => {
    rootDir = mkdtempSync(path.join(tmpdir(), 'aegis-mappack-'));
    service = new MapPackService(rootDir);
  });

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  it('imports a valid map pack zip, lists it, serves tiles and landmarks, and deletes it', () => {
    const zipBytes = zipSync({
      'manifest.json': strToU8(JSON.stringify(VALID_MANIFEST)),
      'landmarks.json': strToU8(JSON.stringify(SAMPLE_LANDMARKS)),
      'tiles/sat/0/0/0.webp': new Uint8Array([0x52, 0x49, 0x46, 0x46]),
    });

    const imported = service.importPackZip(Buffer.from(zipBytes));
    expect(imported.map.id).toBe('chernarusplus');
    expect(imported.landmarksCount).toBe(1);
    expect(imported.tilesCount).toBe(1);

    expect(service.listPacks()).toHaveLength(1);
    expect(service.findPackByWorldName('ChernarusPlusGloom')?.id).toBe('chernarusplus');
    expect(service.getLandmarks('chernarusplus')).toEqual(SAMPLE_LANDMARKS);
    expect(service.readTile({ mapId: 'chernarusplus', layer: 'sat', z: 0, x: 0, y: 0 })).toEqual(
      Buffer.from([0x52, 0x49, 0x46, 0x46]),
    );

    service.deletePack('chernarusplus');
    expect(service.listPacks()).toEqual([]);
  });

  it('rejects zip-slip traversal paths inside the archive', () => {
    const zipBytes = zipSync({
      'manifest.json': strToU8(JSON.stringify(VALID_MANIFEST)),
      '../evil.txt': strToU8('nope'),
    });

    expect(() => service.importPackZip(Buffer.from(zipBytes))).toThrow(ServiceError);
  });

  it('rejects archives missing manifest.json or tiles', () => {
    const noManifest = zipSync({ 'tiles/sat/0/0/0.webp': new Uint8Array([1, 2, 3]) });
    expect(() => service.importPackZip(Buffer.from(noManifest))).toThrow(ServiceError);

    const noTiles = zipSync({ 'manifest.json': strToU8(JSON.stringify(VALID_MANIFEST)) });
    expect(() => service.importPackZip(Buffer.from(noTiles))).toThrow(ServiceError);
  });

  it('throws MAP_TILE_NOT_FOUND for invalid or missing tile coordinates', () => {
    expect(() =>
      service.readTile({ mapId: 'chernarusplus', layer: 'sat', z: 0, x: 0, y: 0 }),
    ).toThrow(ServiceError);
    expect(() =>
      service.readTile({ mapId: 'chernarusplus', layer: 'sat', z: -1, x: 0, y: 0 }),
    ).toThrow(ServiceError);
  });
});
