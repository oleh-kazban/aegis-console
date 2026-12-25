import { describe, expect, it } from 'vitest';

import {
  MAP_LAYER_ID_REGEX,
  MAP_PACK_ID_REGEX,
  mapOverlayLayerSchema,
  mapOverlayMarkerSchema,
  mapPackManifestSchema,
  serverLootMapResponseSchema,
  serverTacticalMapResponseSchema,
} from './world.contract';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';

const manifest = {
  schemaVersion: 1,
  id: 'testmap',
  displayName: 'Test Map',
  worldNames: ['testmap'],
  worldSizeMeters: 1000,
  maxZoom: 1,
  layers: [{ id: 'sat', label: 'Satellite' }],
};

describe('map pack and layer id patterns', () => {
  it.each(['con', 'prn', 'aux', 'nul', 'com1', 'com9', 'lpt1', 'lpt9'])(
    'rejects the Windows device name %s',
    name => {
      expect(MAP_PACK_ID_REGEX.test(name)).toBe(false);
      expect(MAP_LAYER_ID_REGEX.test(name)).toBe(false);
    },
  );

  it.each(['console', 'com10', 'com0', 'lpt0', 'nulx', 'aux-1'])('accepts %s', name => {
    expect(MAP_PACK_ID_REGEX.test(name)).toBe(true);
  });

  it.each(['', '../x', 'a/b', 'a\\b', 'A', '-a', '_a', 'a b', 'a.b', 'a\0b'])(
    'rejects the unsafe id %j',
    id => {
      expect(MAP_PACK_ID_REGEX.test(id)).toBe(false);
      expect(MAP_LAYER_ID_REGEX.test(id)).toBe(false);
    },
  );

  it('limits pack ids to 64 characters and layer ids to 32', () => {
    expect(MAP_PACK_ID_REGEX.test('a'.repeat(64))).toBe(true);
    expect(MAP_PACK_ID_REGEX.test('a'.repeat(65))).toBe(false);
    expect(MAP_LAYER_ID_REGEX.test('a'.repeat(32))).toBe(true);
    expect(MAP_LAYER_ID_REGEX.test('a'.repeat(33))).toBe(false);
  });
});

describe('mapPackManifestSchema', () => {
  it('applies defaults for tileSize and minZoom', () => {
    const parsed = mapPackManifestSchema.parse(manifest);
    expect(parsed.tileSize).toBe(256);
    expect(parsed.minZoom).toBe(0);
  });

  it('rejects a reserved pack id and a reserved layer id', () => {
    expect(mapPackManifestSchema.safeParse({ ...manifest, id: 'con' }).success).toBe(false);
    expect(
      mapPackManifestSchema.safeParse({ ...manifest, layers: [{ id: 'nul', label: 'x' }] }).success,
    ).toBe(false);
  });

  it('rejects an unknown schemaVersion and empty layers', () => {
    expect(mapPackManifestSchema.safeParse({ ...manifest, schemaVersion: 2 }).success).toBe(false);
    expect(mapPackManifestSchema.safeParse({ ...manifest, layers: [] }).success).toBe(false);
  });
});

describe('overlay label references', () => {
  const marker = { id: 'm', label: 'Fixed', x: 1, z: 2 };

  it('treats labelKey and labelIndex as optional', () => {
    expect(mapOverlayMarkerSchema.safeParse(marker).success).toBe(true);
    expect(
      mapOverlayMarkerSchema.safeParse({ ...marker, labelKey: 'aiZoneN', labelIndex: 3 }).success,
    ).toBe(true);
  });

  it.each([0, -1, 1.5])('rejects labelIndex %s', labelIndex => {
    expect(mapOverlayMarkerSchema.safeParse({ ...marker, labelIndex }).success).toBe(false);
  });

  it('rejects an empty labelKey', () => {
    expect(mapOverlayMarkerSchema.safeParse({ ...marker, labelKey: '' }).success).toBe(false);
  });

  it('accepts labelKey on a layer', () => {
    const layer = {
      id: 'l',
      label: 'L',
      labelKey: 'k',
      color: '#fff',
      count: 0,
      polylines: [],
      circles: [],
      markers: [],
    };
    expect(mapOverlayLayerSchema.safeParse(layer).success).toBe(true);
  });
});

describe('server world responses', () => {
  it('requires a uuid serverId on the tactical response and defaults the lists', () => {
    const base = {
      worldName: null,
      matchedMapId: null,
      source: 'none',
      updatedAt: null,
      players: [],
      events: [],
    };
    const parsed = serverTacticalMapResponseSchema.parse({ ...base, serverId: SERVER_ID });
    expect(parsed.vehicles).toEqual([]);
    expect(parsed.overlays).toEqual([]);
    expect(serverTacticalMapResponseSchema.safeParse({ ...base, serverId: 'nope' }).success).toBe(
      false,
    );
  });

  it('requires a uuid serverId on the loot response', () => {
    const base = {
      worldName: null,
      matchedMapId: null,
      missionPath: null,
      categories: [],
      usages: [],
      tiers: [],
      items: [],
      spawnPoints: [],
      zones: [],
      diagnostics: { typesFilesCount: 0, buildingsCount: 0, zeroSpawnItems: 0 },
    };
    expect(serverLootMapResponseSchema.safeParse({ ...base, serverId: SERVER_ID }).success).toBe(
      true,
    );
    expect(serverLootMapResponseSchema.safeParse({ ...base, serverId: 'x' }).success).toBe(false);
  });
});
