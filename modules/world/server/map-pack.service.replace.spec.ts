import { strToU8 } from 'fflate';
import * as fs from 'node:fs';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildPackZip,
  catchServiceError,
  TILE_BYTES,
  VALID_MANIFEST,
} from './__fixtures__/map-pack-zip';
import { MapPackService } from './map-pack.service';

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, renameSync: vi.fn(actual.renameSync), rmSync: vi.fn(actual.rmSync) };
});

const actualFs = await vi.importActual<typeof import('node:fs')>('node:fs');
const realRename = actualFs.renameSync;
const renameMock = vi.mocked(fs.renameSync);
const rmMock = vi.mocked(fs.rmSync);

describe('MapPackService replace, delete and leftovers', () => {
  let rootDir: string;
  let service: MapPackService;

  beforeEach(() => {
    rootDir = mkdtempSync(path.join(tmpdir(), 'aegis-mappack-rep-'));
    service = new MapPackService(rootDir);
    renameMock.mockReset();
    renameMock.mockImplementation(realRename);
    rmMock.mockReset();
    rmMock.mockImplementation(actualFs.rmSync);
  });

  afterEach(() => {
    rmMock.mockImplementation(actualFs.rmSync);
    rmSync(rootDir, { recursive: true, force: true });
  });

  it('keeps the old pack when installing the replacement fails on the second rename', () => {
    service.importPackZip(buildPackZip({}, { displayName: 'Old Name' }));
    let calls = 0;
    renameMock.mockImplementation((from, to) => {
      calls += 1;
      if (calls === 2) throw new Error('disk full');
      realRename(from, to);
    });

    expect(() => service.importPackZip(buildPackZip({}, { displayName: 'New Name' }))).toThrow(
      'disk full',
    );

    expect(service.listPacks().map(p => p.displayName)).toEqual(['Old Name']);
    expect(service.readTile({ mapId: 'testmap', layer: 'sat', z: 0, x: 0, y: 0 })).toEqual(
      Buffer.from(TILE_BYTES),
    );
    expect(readdirSync(rootDir)).toEqual(['testmap']);
  });

  it('restores the old pack and rethrows the original error when staging cleanup fails too', () => {
    service.importPackZip(buildPackZip({}, { displayName: 'Old Name' }));
    let calls = 0;
    renameMock.mockImplementation((from, to) => {
      calls += 1;
      if (calls === 2) throw new Error('disk full');
      realRename(from, to);
    });
    rmMock.mockImplementation((target, options) => {
      if (path.basename(String(target)).startsWith('.staging-')) throw new Error('resource busy');
      actualFs.rmSync(target, options);
    });

    expect(() => service.importPackZip(buildPackZip({}, { displayName: 'New Name' }))).toThrow(
      'disk full',
    );

    expect(service.listPacks().map(p => p.displayName)).toEqual(['Old Name']);
  });

  it('removes the staging folder and leaves no pack when a first import fails', () => {
    renameMock.mockImplementation(() => {
      throw new Error('rename denied');
    });

    expect(() => service.importPackZip(buildPackZip())).toThrow('rename denied');

    expect(service.listPacks()).toEqual([]);
    expect(readdirSync(rootDir)).toEqual([]);
  });

  it('replaces an existing pack and removes the backup after a successful import', () => {
    service.importPackZip(buildPackZip({}, { displayName: 'Old Name' }));
    service.importPackZip(buildPackZip({}, { displayName: 'New Name' }));

    expect(service.listPacks().map(p => p.displayName)).toEqual(['New Name']);
    expect(readdirSync(rootDir)).toEqual(['testmap']);
  });

  it('moves a pack aside under a .deleted- name before removing it', () => {
    service.importPackZip(buildPackZip());
    renameMock.mockClear();

    service.deletePack('testmap');

    const [from, to] = renameMock.mock.calls[0];
    expect(path.basename(String(from))).toBe('testmap');
    expect(path.basename(String(to))).toMatch(/^\.deleted-testmap-/);
    expect(readdirSync(rootDir)).toEqual([]);
    expect(service.listPacks()).toEqual([]);
  });

  const failCleanup = () =>
    rmMock.mockImplementation(() => {
      throw Object.assign(new Error('resource busy'), { code: 'EBUSY' });
    });

  it('still succeeds when the deleted pack cannot be cleaned up', () => {
    service.importPackZip(buildPackZip());
    failCleanup();

    expect(() => service.deletePack('testmap')).not.toThrow();

    expect(service.listPacks()).toEqual([]);
    expect(readdirSync(rootDir)).toEqual([expect.stringMatching(/^\.deleted-testmap-/)]);
  });

  it('still succeeds when the backup of a replaced pack cannot be cleaned up', () => {
    service.importPackZip(buildPackZip({}, { displayName: 'Old Name' }));
    failCleanup();

    const result = service.importPackZip(buildPackZip({}, { displayName: 'New Name' }));

    expect(result.map.displayName).toBe('New Name');
    expect(service.listPacks().map(p => p.displayName)).toEqual(['New Name']);
    expect(readdirSync(rootDir).some(name => name.startsWith('.backup-testmap-'))).toBe(true);
  });

  it('answers 404 MAP_PACK_NOT_FOUND when deleting a missing or invalid pack id', () => {
    for (const id of ['missing', 'con', '../x']) {
      const err = catchServiceError(() => service.deletePack(id));
      expect(err.statusCode).toBe(404);
      expect(err.errorCode).toBe('MAP_PACK_NOT_FOUND');
    }
  });

  it('never lists or serves .staging-, .backup- and .deleted- leftovers', () => {
    for (const prefix of ['.staging-', '.backup-', '.deleted-']) {
      const dir = path.join(rootDir, `${prefix}testmap-abc`);
      mkdirSync(path.join(dir, 'tiles', 'sat', '0', '0'), { recursive: true });
      writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(VALID_MANIFEST));
      writeFileSync(path.join(dir, 'tiles', 'sat', '0', '0', '0.webp'), TILE_BYTES);
      const err = catchServiceError(() => service.getPack(`${prefix}testmap-abc`));
      expect(err.errorCode).toBe('MAP_PACK_NOT_FOUND');
    }

    expect(service.listPacks()).toEqual([]);
    expect(service.findPackByWorldName('testmap')).toBeNull();
  });

  it('skips a folder whose manifest id differs from the folder name, or is corrupt', () => {
    mkdirSync(path.join(rootDir, 'wrongname'));
    writeFileSync(path.join(rootDir, 'wrongname', 'manifest.json'), JSON.stringify(VALID_MANIFEST));
    mkdirSync(path.join(rootDir, 'corrupt'));
    writeFileSync(path.join(rootDir, 'corrupt', 'manifest.json'), '{nope');
    mkdirSync(path.join(rootDir, 'nomanifest'));
    writeFileSync(path.join(rootDir, 'a-file'), 'x');

    expect(service.listPacks()).toEqual([]);
  });

  it('lists packs sorted by display name and finds them by world name or id', () => {
    service.importPackZip(
      buildPackZip({}, { id: 'bmap', displayName: 'Zeta', worldNames: ['w2'] }),
    );
    service.importPackZip(
      buildPackZip({}, { id: 'amap', displayName: 'Alpha', worldNames: ['W1'] }),
    );

    expect(service.listPacks().map(p => p.id)).toEqual(['amap', 'bmap']);
    expect(service.findPackByWorldName(' w1 ')?.id).toBe('amap');
    expect(service.findPackByWorldName('BMAP')?.id).toBe('bmap');
    expect(service.findPackByWorldName('')).toBeNull();
    expect(service.findPackByWorldName(null)).toBeNull();
    expect(service.findPackByWorldName('unknown')).toBeNull();
  });

  it('returns an empty list when the maps folder does not exist yet', () => {
    expect(new MapPackService(path.join(rootDir, 'nope')).listPacks()).toEqual([]);
  });

  it('answers 404 MAP_PACK_NOT_FOUND for a missing, invalid or unreadable manifest', () => {
    mkdirSync(path.join(rootDir, 'badjson'));
    writeFileSync(path.join(rootDir, 'badjson', 'manifest.json'), '{nope');
    mkdirSync(path.join(rootDir, 'badschema'));
    writeFileSync(path.join(rootDir, 'badschema', 'manifest.json'), '{}');

    for (const id of ['absent', 'badjson', 'badschema', 'nul']) {
      const err = catchServiceError(() => service.getPack(id));
      expect(err.statusCode).toBe(404);
      expect(err.errorCode).toBe('MAP_PACK_NOT_FOUND');
    }
  });

  it('returns no landmarks when landmarks.json is absent or invalid', () => {
    service.importPackZip(buildPackZip());
    expect(service.getLandmarks('testmap')).toEqual([]);
    writeFileSync(path.join(rootDir, 'testmap', 'landmarks.json'), '{nope');
    expect(service.getLandmarks('testmap')).toEqual([]);
    writeFileSync(path.join(rootDir, 'testmap', 'landmarks.json'), strToU8('[{"id":1}]'));
    expect(service.getLandmarks('testmap')).toEqual([]);
  });

  it.each([
    ['a negative zoom', { z: -1, x: 0, y: 0 }],
    ['a zoom above 10', { z: 11, x: 0, y: 0 }],
    ['a negative x', { z: 0, x: -1, y: 0 }],
    ['a fractional y', { z: 0, x: 0, y: 0.5 }],
    ['a missing tile', { z: 0, x: 5, y: 5 }],
  ])('answers 404 MAP_TILE_NOT_FOUND for %s', (_label, coords) => {
    service.importPackZip(buildPackZip());
    const err = catchServiceError(() =>
      service.readTile({ mapId: 'testmap', layer: 'sat', ...coords }),
    );
    expect(err.statusCode).toBe(404);
    expect(err.errorCode).toBe('MAP_TILE_NOT_FOUND');
  });

  it.each(['con', '../sat', 'sat/..', 'SAT'])(
    'answers MAP_TILE_NOT_FOUND for the layer %j',
    layer => {
      service.importPackZip(buildPackZip());
      const err = catchServiceError(() =>
        service.readTile({ mapId: 'testmap', layer, z: 0, x: 0, y: 0 }),
      );
      expect(err.errorCode).toBe('MAP_TILE_NOT_FOUND');
    },
  );

  it('answers MAP_TILE_NOT_FOUND when a tile is requested from an invalid pack id', () => {
    const err = catchServiceError(() =>
      service.readTile({ mapId: '..', layer: 'sat', z: 0, x: 0, y: 0 }),
    );
    expect(err.errorCode).toBe('MAP_TILE_NOT_FOUND');
  });
});
