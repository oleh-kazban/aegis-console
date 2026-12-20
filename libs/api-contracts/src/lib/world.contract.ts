import { z } from 'zod';

// The lookahead rejects Windows reserved device names (ids are lowercase-only, so no `i` flag).
export const MAP_PACK_ID_REGEX =
  /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$)[a-z0-9][a-z0-9_-]{0,63}$/;
export const MAP_LAYER_ID_REGEX =
  /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$)[a-z0-9][a-z0-9_-]{0,31}$/;

export const mapPackLayerSchema = z.object({
  id: z.string().regex(MAP_LAYER_ID_REGEX),
  label: z.string().min(1).max(64),
  default: z.boolean().optional(),
});
export type MapPackLayerDto = z.infer<typeof mapPackLayerSchema>;

export const mapPackSourceSchema = z.object({
  dayzVersion: z.string().min(1).max(64).optional(),
  dayzMinorVersion: z.string().min(1).max(32).optional(),
  mapVersion: z.string().min(1).max(64).optional(),
});
export type MapPackSourceDto = z.infer<typeof mapPackSourceSchema>;

export const mapPackManifestSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().regex(MAP_PACK_ID_REGEX),
  displayName: z.string().min(1).max(128),
  worldNames: z.array(z.string().min(1).max(128)).min(1),
  worldSizeMeters: z.number().positive().max(100_000),
  tileSize: z.number().int().positive().max(2048).default(256),
  minZoom: z.number().int().min(0).max(10).default(0),
  maxZoom: z.number().int().min(0).max(10),
  layers: z.array(mapPackLayerSchema).min(1),
  source: mapPackSourceSchema.optional(),
  generatedAt: z.string().optional(),
  generator: z.string().optional(),
});
export type MapPackManifestDto = z.infer<typeof mapPackManifestSchema>;

export const mapPackListResponseSchema = z.object({
  maps: z.array(mapPackManifestSchema),
});
export type MapPackListResponseDto = z.infer<typeof mapPackListResponseSchema>;

export const mapPackImportResponseSchema = z.object({
  map: mapPackManifestSchema,
  landmarksCount: z.number().int().min(0),
  tilesCount: z.number().int().min(0),
});
export type MapPackImportResponseDto = z.infer<typeof mapPackImportResponseSchema>;

export const mapLandmarkSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  nativeName: z.string().optional(),
  type: z.string().min(1),
  x: z.number(),
  z: z.number(),
});
export type MapLandmarkDto = z.infer<typeof mapLandmarkSchema>;

export const mapLandmarksResponseSchema = z.object({
  mapId: z.string().regex(MAP_PACK_ID_REGEX),
  landmarks: z.array(mapLandmarkSchema),
});
export type MapLandmarksResponseDto = z.infer<typeof mapLandmarksResponseSchema>;

export const tacticalPlayerSourceSchema = z.enum(['telemetry', 'adm']);
export type TacticalPlayerSource = z.infer<typeof tacticalPlayerSourceSchema>;

export const tacticalTerjeStatsSchema = z.object({
  painLevel: z.number().int().min(0).optional(),
  mindLevel: z.number().int().min(0).optional(),
  hematomas: z.number().int().min(0).optional(),
  zVirusLevel: z.number().int().min(0).optional(),
  sepsisLevel: z.number().int().min(0).optional(),
  poisonLevel: z.number().int().min(0).optional(),
  overdoseLevel: z.number().int().min(0).optional(),
  influenzaLevel: z.number().int().min(0).optional(),
  biohazardLevel: z.number().int().min(0).optional(),
  contusion: z.boolean().optional(),
  radiationLevel: z.number().int().min(0).optional(),
  radiationValue: z.number().min(0).optional(),
});
export type TacticalTerjeStatsDto = z.infer<typeof tacticalTerjeStatsSchema>;

export const tacticalPlayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  x: z.number(),
  z: z.number(),
  y: z.number().nullable(),
  heading: z.number().nullable(),
  online: z.boolean(),
  lastSeen: z.string().nullable(),
  source: tacticalPlayerSourceSchema,
  health: z.number().nullable().optional(),
  blood: z.number().nullable().optional(),
  energy: z.number().nullable().optional(),
  water: z.number().nullable().optional(),
  bleedingSources: z.number().int().min(0).nullable().optional(),
  unconscious: z.boolean().nullable().optional(),
  alive: z.boolean().nullable().optional(),
  inVehicle: z.boolean().nullable().optional(),
  vehicleType: z.string().nullable().optional(),
  itemInHands: z.string().nullable().optional(),
  terje: tacticalTerjeStatsSchema.nullable().optional(),
});
export type TacticalPlayerDto = z.infer<typeof tacticalPlayerSchema>;

export const tacticalVehicleSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  x: z.number(),
  z: z.number(),
  y: z.number().nullable(),
  heading: z.number().nullable(),
  health: z.number().nullable(),
  occupied: z.boolean(),
});
export type TacticalVehicleDto = z.infer<typeof tacticalVehicleSchema>;

export const tacticalEventSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['kill', 'hit', 'suicide', 'death']),
  timestamp: z.string().nullable(),
  x: z.number(),
  z: z.number(),
  playerName: z.string().min(1),
  otherPlayerName: z.string().nullable(),
  weapon: z.string().nullable(),
  distance: z.number().nullable(),
});
export type TacticalEventDto = z.infer<typeof tacticalEventSchema>;

export const mapOverlayPointSchema = z.object({
  x: z.number(),
  z: z.number(),
});
export type MapOverlayPointDto = z.infer<typeof mapOverlayPointSchema>;

/** Stable key for a fixed English label; the web translates it and falls back to `label`. */
const labelKeySchema = z.string().min(1).optional();
const labelIndexSchema = z.number().int().positive().optional();

export const mapOverlayPolylineSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  labelKey: labelKeySchema,
  labelIndex: labelIndexSchema,
  details: z.string().optional(),
  color: z.string().min(1).optional(),
  points: z.array(mapOverlayPointSchema).min(1),
  closed: z.boolean().optional(),
});
export type MapOverlayPolylineDto = z.infer<typeof mapOverlayPolylineSchema>;

export const mapOverlayCircleSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  labelKey: labelKeySchema,
  labelIndex: labelIndexSchema,
  details: z.string().optional(),
  color: z.string().min(1).optional(),
  x: z.number(),
  z: z.number(),
  radius: z.number().positive(),
});
export type MapOverlayCircleDto = z.infer<typeof mapOverlayCircleSchema>;

export const mapOverlayMarkerSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  labelKey: labelKeySchema,
  labelIndex: labelIndexSchema,
  details: z.string().optional(),
  color: z.string().min(1).optional(),
  x: z.number(),
  z: z.number(),
});
export type MapOverlayMarkerDto = z.infer<typeof mapOverlayMarkerSchema>;

export const mapOverlayLegendItemSchema = z.object({
  label: z.string().min(1),
  labelKey: labelKeySchema,
  labelIndex: labelIndexSchema,
  color: z.string().min(1),
  count: z.number().int().min(0),
});
export type MapOverlayLegendItemDto = z.infer<typeof mapOverlayLegendItemSchema>;

export const mapOverlayLayerSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  labelKey: labelKeySchema,
  labelIndex: labelIndexSchema,
  color: z.string().min(1),
  count: z.number().int().min(0),
  legend: z.array(mapOverlayLegendItemSchema).optional(),
  polylines: z.array(mapOverlayPolylineSchema),
  circles: z.array(mapOverlayCircleSchema),
  markers: z.array(mapOverlayMarkerSchema),
});
export type MapOverlayLayerDto = z.infer<typeof mapOverlayLayerSchema>;

export const serverTacticalMapResponseSchema = z.object({
  serverId: z.uuid(),
  worldName: z.string().nullable(),
  matchedMapId: z.string().nullable(),
  source: z.enum(['telemetry', 'adm', 'none']),
  updatedAt: z.string().nullable(),
  players: z.array(tacticalPlayerSchema),
  events: z.array(tacticalEventSchema),
  vehicles: z.array(tacticalVehicleSchema).default([]),
  overlays: z.array(mapOverlayLayerSchema).default([]),
});
export type ServerTacticalMapResponseDto = z.infer<typeof serverTacticalMapResponseSchema>;

export const lootItemSummarySchema = z.object({
  name: z.string().min(1),
  nominal: z.number().int().min(0),
  min: z.number().int().min(0),
  category: z.string().nullable(),
  usages: z.array(z.string()),
  tiers: z.array(z.string()),
  spawnPointCount: z.number().int().min(0),
});
export type LootItemSummaryDto = z.infer<typeof lootItemSummarySchema>;

export const lootSpawnPointSchema = z.object({
  x: z.number(),
  z: z.number(),
  group: z.string().min(1),
  usages: z.array(z.string()),
  categories: z.array(z.string()),
  weight: z.number().int().min(1),
});
export type LootSpawnPointDto = z.infer<typeof lootSpawnPointSchema>;

export const lootEffectZoneSchema = z.object({
  name: z.string().min(1),
  type: z.string().min(1),
  x: z.number(),
  z: z.number(),
  radius: z.number().positive(),
});
export type LootEffectZoneDto = z.infer<typeof lootEffectZoneSchema>;

export const serverLootMapResponseSchema = z.object({
  serverId: z.uuid(),
  worldName: z.string().nullable(),
  matchedMapId: z.string().nullable(),
  missionPath: z.string().nullable(),
  categories: z.array(z.string()),
  usages: z.array(z.string()),
  tiers: z.array(z.string()),
  items: z.array(lootItemSummarySchema),
  spawnPoints: z.array(lootSpawnPointSchema),
  zones: z.array(lootEffectZoneSchema),
  overlays: z.array(mapOverlayLayerSchema).default([]),
  diagnostics: z.object({
    typesFilesCount: z.number().int().min(0),
    buildingsCount: z.number().int().min(0),
    zeroSpawnItems: z.number().int().min(0),
  }),
});
export type ServerLootMapResponseDto = z.infer<typeof serverLootMapResponseSchema>;
