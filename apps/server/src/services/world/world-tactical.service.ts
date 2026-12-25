import { eq } from 'drizzle-orm';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import type {
  MapOverlayLayerDto,
  ServerTacticalMapResponseDto,
  TacticalPlayerDto,
  TacticalVehicleDto,
} from '@aegis/api-contracts';
import { type DsmDatabase, servers } from '@aegis/database';

import type { ModuleStateService } from '../modules/module-state.service';
import { ServiceError } from '../service-error';

import type { MapPackService } from './map-pack.service';
import { type AdmCacheEntry, collectAdmSnapshot, setBoundedCache } from './world-adm-tail';
import { collectServerMapOverlays } from './world-overlays.service';
import { readFileCapped } from './world-overlays-common';

const OVERLAYS_CACHE_TTL_MS = 60_000;
// The mod flushes every 10 s and the UI polls every 15 s.
const TELEMETRY_MAX_AGE_MS = 30_000;
const MAX_TELEMETRY_BYTES = 2 * 1024 * 1024;

interface OverlaysCacheEntry {
  expiresAt: number;
  overlays: MapOverlayLayerDto[];
}

// DayZ's JsonFileLoader serializes Enforce Script `bool` values as `0` or `1`.
const enScriptBool = z.union([z.boolean(), z.number()]).transform(v => Boolean(v));

const telemetryTerjeSchema = z.object({
  painLevel: z.number().int().min(0).optional(),
  mindLevel: z.number().int().min(0).optional(),
  hematomas: z.number().int().min(0).optional(),
  zVirusLevel: z.number().int().min(0).optional(),
  sepsisLevel: z.number().int().min(0).optional(),
  poisonLevel: z.number().int().min(0).optional(),
  overdoseLevel: z.number().int().min(0).optional(),
  influenzaLevel: z.number().int().min(0).optional(),
  biohazardLevel: z.number().int().min(0).optional(),
  contusion: enScriptBool.optional(),
  radiationLevel: z.number().int().min(0).optional(),
  radiationValue: z.number().min(0).optional(),
});

const telemetryPlayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  x: z.number(),
  z: z.number(),
  y: z.number().nullable().optional(),
  heading: z.number().nullable().optional(),
  health: z.number().nullable().optional(),
  blood: z.number().nullable().optional(),
  energy: z.number().nullable().optional(),
  water: z.number().nullable().optional(),
  bleedingSources: z.number().int().min(0).nullable().optional(),
  unconscious: enScriptBool.nullable().optional(),
  alive: enScriptBool.nullable().optional(),
  inVehicle: enScriptBool.nullable().optional(),
  vehicleType: z.string().nullable().optional(),
  itemInHands: z.string().nullable().optional(),
  terje: telemetryTerjeSchema.nullable().optional(),
});

const telemetryVehicleSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  x: z.number(),
  z: z.number(),
  y: z.number().nullable().optional(),
  heading: z.number().nullable().optional(),
  health: z.number().nullable().optional(),
  occupied: enScriptBool.optional(),
});

const telemetrySnapshotSchema = z.object({
  updatedAt: z.string().optional(),
  players: z.array(telemetryPlayerSchema).default([]),
  vehicles: z.array(telemetryVehicleSchema).optional(),
});

export function extractWorldNameFromTemplate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (trimmed.length === 0) return null;
  const base = path.basename(trimmed.replace(/\\/g, '/'));
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < base.length - 1) {
    return base.slice(dotIdx + 1).toLowerCase();
  }
  return base.toLowerCase();
}

export function resolveServerProfileDir(server: {
  installPath: string;
  profilePath: string | null;
}): string | null {
  if (!server.profilePath) return null;
  if (path.isAbsolute(server.profilePath)) {
    return existsSync(server.profilePath) ? server.profilePath : null;
  }
  const joined = path.join(server.installPath, server.profilePath);
  return existsSync(joined) ? joined : null;
}

export function resolveServerMissionDir(server: {
  installPath: string;
  missionPath: string | null;
}): string | null {
  if (server.missionPath) {
    const candidates = path.isAbsolute(server.missionPath)
      ? [server.missionPath]
      : [
          path.join(server.installPath, server.missionPath),
          path.join(server.installPath, 'mpmissions', server.missionPath),
        ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
  }
  const configPath = path.join(server.installPath, 'serverDZ.cfg');
  if (!existsSync(configPath)) return null;
  try {
    const text = readFileSync(configPath, 'utf8');
    const match = /\btemplate\s*=\s*"([^"]+)"/i.exec(text);
    if (!match) return null;
    const candidate = path.join(server.installPath, 'mpmissions', match[1].trim());
    return existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function resolveServerWorldName(server: {
  installPath: string;
  missionPath: string | null;
}): string | null {
  if (server.missionPath) {
    const fromMission = extractWorldNameFromTemplate(server.missionPath);
    if (fromMission) return fromMission;
  }
  const configPath = path.join(server.installPath, 'serverDZ.cfg');
  if (existsSync(configPath)) {
    try {
      const text = readFileSync(configPath, 'utf8');
      const match = /\btemplate\s*=\s*"([^"]+)"/i.exec(text);
      if (match) {
        return extractWorldNameFromTemplate(match[1]);
      }
    } catch {
      // Ignore unreadable serverDZ.cfg
    }
  }
  return null;
}

function buildLiveVehiclesOverlay(vehicles: TacticalVehicleDto[]): MapOverlayLayerDto | null {
  if (vehicles.length === 0) return null;
  let occupiedCount = 0;
  for (const v of vehicles) {
    if (v.occupied) occupiedCount++;
  }
  const emptyCount = vehicles.length - occupiedCount;
  return {
    id: 'live-vehicles',
    label: 'Live Vehicles',
    labelKey: 'liveVehicles',
    color: '#0ea5e9',
    count: vehicles.length,
    legend: [
      { label: 'Occupied', labelKey: 'occupied', color: '#f59e0b', count: occupiedCount },
      { label: 'Empty', labelKey: 'empty', color: '#0ea5e9', count: emptyCount },
    ],
    polylines: [],
    circles: [],
    markers: vehicles.map(v => ({
      id: `veh-${v.id}`,
      label: v.type,
      details: [
        v.occupied ? 'Occupied' : 'Empty',
        v.health !== null ? `HP: ${Math.round(v.health)}%` : null,
        `${Math.round(v.x)}, ${Math.round(v.z)}`,
      ]
        .filter(Boolean)
        .join(' · '),
      color: v.occupied ? '#f59e0b' : '#0ea5e9',
      x: v.x,
      z: v.z,
    })),
  };
}

function tryReadTelemetrySnapshot(profilePath: string): {
  players: TacticalPlayerDto[];
  vehicles: TacticalVehicleDto[];
  updatedAt: string;
  ageMs: number;
} | null {
  const snapPath = path.join(profilePath, 'aegis-telemetry', 'players.json');
  try {
    const { text, mtimeMs } = readFileCapped(snapPath, MAX_TELEMETRY_BYTES);
    if (text === null) return null;
    const parsed = telemetrySnapshotSchema.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    const updatedAt = parsed.data.updatedAt ?? new Date(mtimeMs).toISOString();
    // An unparseable mod timestamp falls back to the file mtime.
    const stamp = Date.parse(updatedAt);
    const ageMs = Date.now() - (Number.isNaN(stamp) ? mtimeMs : stamp);
    const players: TacticalPlayerDto[] = parsed.data.players.map(p => ({
      id: p.id,
      name: p.name,
      x: p.x,
      z: p.z,
      y: p.y ?? null,
      heading: p.heading ?? null,
      online: true,
      lastSeen: updatedAt,
      source: 'telemetry',
      health: p.health ?? null,
      blood: p.blood ?? null,
      energy: p.energy ?? null,
      water: p.water ?? null,
      bleedingSources: p.bleedingSources ?? null,
      unconscious: p.unconscious ?? null,
      alive: p.alive ?? null,
      inVehicle: p.inVehicle ?? null,
      vehicleType: p.vehicleType || null,
      itemInHands: p.itemInHands || null,
      terje: p.terje ?? null,
    }));
    const vehicles: TacticalVehicleDto[] = (parsed.data.vehicles ?? []).map(v => ({
      id: v.id,
      type: v.type,
      x: v.x,
      z: v.z,
      y: v.y ?? null,
      heading: v.heading ?? null,
      health: v.health ?? null,
      occupied: Boolean(v.occupied),
    }));
    return { players, vehicles, updatedAt, ageMs };
  } catch {
    return null;
  }
}

export class WorldTacticalService {
  private readonly overlaysCache = new Map<string, OverlaysCacheEntry>();
  private readonly admCache = new Map<string, AdmCacheEntry>();

  constructor(
    private readonly db: DsmDatabase,
    private readonly mapPacks: MapPackService,
    private readonly moduleState?: Pick<ModuleStateService, 'inactiveMapLayerIds'>,
  ) {}

  private getCachedOverlays(
    missionDir: string | null,
    profileDir: string | null,
  ): MapOverlayLayerDto[] {
    const key = `${missionDir ?? ''}|${profileDir ?? ''}`;
    const now = Date.now();
    const cached = this.overlaysCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.overlays;
    }
    const overlays = collectServerMapOverlays(missionDir, profileDir);
    setBoundedCache(this.overlaysCache, key, {
      expiresAt: now + OVERLAYS_CACHE_TTL_MS,
      overlays,
    });
    return overlays;
  }

  getServerTacticalState(serverId: string): ServerTacticalMapResponseDto {
    const server = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server) {
      throw new ServiceError(404, 'SERVER_NOT_FOUND', `Server "${serverId}" not found.`);
    }

    const worldName = resolveServerWorldName(server);
    const matchedPack = this.mapPacks.findPackByWorldName(worldName);
    const profileDir = resolveServerProfileDir(server);
    const missionDir = resolveServerMissionDir(server);
    // Filtered into a new array: the cached one is shared by servers with the same folders.
    const hidden = this.moduleState?.inactiveMapLayerIds(server);
    const overlays = this.getCachedOverlays(missionDir, profileDir).filter(
      layer => !hidden?.has(layer.id),
    );
    const adm = collectAdmSnapshot(profileDir, server.status === 'running', this.admCache);

    if (profileDir && server.status === 'running') {
      const telemetry = tryReadTelemetrySnapshot(profileDir);
      if (telemetry && telemetry.ageMs <= TELEMETRY_MAX_AGE_MS) {
        const vehLayer = buildLiveVehiclesOverlay(telemetry.vehicles);
        return {
          serverId,
          worldName,
          matchedMapId: matchedPack?.id ?? null,
          source: 'telemetry',
          updatedAt: telemetry.updatedAt,
          players: telemetry.players,
          events: adm.events,
          vehicles: telemetry.vehicles,
          overlays: vehLayer ? [vehLayer, ...overlays] : overlays,
        };
      }
    }

    return {
      serverId,
      worldName,
      matchedMapId: matchedPack?.id ?? null,
      source: adm.players.length > 0 || adm.events.length > 0 ? 'adm' : 'none',
      updatedAt: adm.updatedAt,
      players: adm.players,
      events: adm.events,
      vehicles: [],
      overlays,
    };
  }
}
