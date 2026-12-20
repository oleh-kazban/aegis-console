import type {
  LootItemSummaryDto,
  LootSpawnPointDto,
  MapPackManifestDto,
  ServerLootMapResponseDto,
  ServerTacticalMapResponseDto,
  TacticalPlayerDto,
} from '@aegis/api-contracts';

const SERVER_ID = '11111111-1111-4111-8111-111111111111';

export function pack(over: Partial<MapPackManifestDto> = {}): MapPackManifestDto {
  return {
    schemaVersion: 1,
    id: 'alpha',
    displayName: 'Alpha Land',
    worldNames: ['alphaland'],
    worldSizeMeters: 15360,
    tileSize: 256,
    minZoom: 0,
    maxZoom: 4,
    layers: [{ id: 'sat', label: 'Satellite', default: true }],
    ...over,
  };
}

export function player(over: Partial<TacticalPlayerDto> = {}): TacticalPlayerDto {
  return {
    id: 'p1',
    name: 'Survivor One',
    x: 1000,
    z: 2000,
    y: 10,
    heading: 90,
    online: true,
    lastSeen: null,
    source: 'telemetry',
    ...over,
  };
}

export function tactical(
  over: Partial<ServerTacticalMapResponseDto> = {},
): ServerTacticalMapResponseDto {
  return {
    serverId: SERVER_ID,
    worldName: 'alphaland',
    matchedMapId: null,
    source: 'telemetry',
    updatedAt: null,
    players: [],
    events: [],
    vehicles: [],
    overlays: [],
    ...over,
  };
}

export function item(over: Partial<LootItemSummaryDto> = {}): LootItemSummaryDto {
  return {
    name: 'Apple',
    nominal: 10,
    min: 5,
    category: 'food',
    usages: ['Farm'],
    tiers: ['Tier1'],
    spawnPointCount: 3,
    ...over,
  };
}

export function spawn(over: Partial<LootSpawnPointDto> = {}): LootSpawnPointDto {
  return {
    x: 100,
    z: 200,
    group: 'Land_House',
    usages: ['Farm'],
    categories: [],
    weight: 2,
    ...over,
  };
}

export function loot(over: Partial<ServerLootMapResponseDto> = {}): ServerLootMapResponseDto {
  return {
    serverId: SERVER_ID,
    worldName: 'alphaland',
    matchedMapId: null,
    missionPath: 'C:/mission',
    categories: ['food'],
    usages: ['Farm'],
    tiers: [],
    items: [],
    spawnPoints: [],
    zones: [],
    overlays: [],
    diagnostics: { typesFilesCount: 1, buildingsCount: 0, zeroSpawnItems: 0 },
    ...over,
  };
}
