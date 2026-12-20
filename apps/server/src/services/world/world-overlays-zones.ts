import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import type {
  MapOverlayCircleDto,
  MapOverlayLayerDto,
  MapOverlayLegendItemDto,
  MapOverlayMarkerDto,
} from '@aegis/api-contracts';

import {
  buildLegend,
  firstExistingPath,
  type GasAnchorSite,
  readJsonSafe,
  readTextCapped,
  toWorldPoint,
} from './world-overlays-common';

const ROAMING_GROUP_KEYS: Record<string, string> = {
  Military: 'roamingMilitary',
  Settlements: 'roamingSettlements',
  'Hunting / Wild': 'roamingHunting',
  'Other POIs': 'roamingOther',
};

function classifyRoamingType(type: string | undefined): { group: string; color: string } {
  const t = (type ?? 'Local').trim().toLowerCase();
  if (t.includes('military')) return { group: 'Military', color: '#f97316' };
  if (t === 'capital' || t === 'city' || t === 'suburb' || t === 'village') {
    return { group: 'Settlements', color: '#a855f7' };
  }
  if (t === 'deerstand' || t === 'feedshack') {
    return { group: 'Hunting / Wild', color: '#14b8a6' };
  }
  return { group: 'Other POIs', color: '#64748b' };
}

export interface ExpansionSafeZoneRaw {
  Enabled?: number;
  CircleZones?: { Center?: number[]; Radius?: number }[];
}

interface ExpansionTraderZoneRaw {
  m_DisplayName?: string;
  Position?: number[];
  Radius?: number;
}

interface StaticGasZoneRaw {
  Areas?: {
    AreaName?: string;
    Type?: string;
    Data?: { Pos?: number[]; Radius?: number };
  }[];
}

interface DynamicGasMissionRaw {
  Enabled?: number;
  MissionName?: string;
  Data?: { Pos?: number[]; Radius?: number };
}

export interface ExpansionRoamingLocationRaw {
  Name?: string;
  Position?: number[];
  Radius?: number;
  Type?: string;
  Enabled?: number;
}

export function readStaticGasSites(missionDir: string | null): GasAnchorSite[] {
  if (!missionDir) return [];
  const raw = readJsonSafe<StaticGasZoneRaw>(path.join(missionDir, 'cfgEffectArea.json'));
  if (!raw || !Array.isArray(raw.Areas)) return [];

  const sites: GasAnchorSite[] = [];
  for (const area of raw.Areas) {
    if (area.Type && !area.Type.toLowerCase().includes('static')) continue;
    const pt = toWorldPoint(area.Data?.Pos);
    const radius = area.Data?.Radius ?? 100;
    if (!pt) continue;
    const existing = sites.find(s => Math.hypot(s.x - pt.x, s.z - pt.z) <= 350);
    if (!existing) {
      sites.push({ name: area.AreaName?.trim() || 'Static Gas Zone', x: pt.x, z: pt.z, radius });
    }
  }
  return sites;
}

function readExpansionDynamicGasMissions(missionDir: string): GasAnchorSite[] {
  const missionsDir = path.join(missionDir, 'expansion', 'missions');
  if (!existsSync(missionsDir)) return [];
  const sites: GasAnchorSite[] = [];
  for (const entry of readdirSync(missionsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !/^ContaminatedArea_.*\.json$/i.test(entry.name)) continue;
    const raw = readJsonSafe<DynamicGasMissionRaw>(path.join(missionsDir, entry.name));
    if (!raw || raw.Enabled === 0) continue;
    const pt = toWorldPoint(raw.Data?.Pos);
    if (!pt) continue;
    sites.push({
      name: raw.MissionName?.trim() || path.basename(entry.name, '.json'),
      x: pt.x,
      z: pt.z,
      radius: raw.Data?.Radius ?? 120,
    });
  }
  return sites;
}

export function readDynamicGasSites(missionDir: string | null): GasAnchorSite[] {
  if (!missionDir) return [];
  const expansionMissions = readExpansionDynamicGasMissions(missionDir);
  if (expansionMissions.length > 0) return expansionMissions;

  const spawnsPath = path.join(missionDir, 'cfgeventspawns.xml');
  if (!existsSync(spawnsPath)) return [];
  try {
    const xml = readTextCapped(spawnsPath);
    if (xml === null) return [];
    const eventMatch = /<event\s+name="StaticContaminatedArea"[^>]*>([\s\S]*?)<\/event>/i.exec(xml);
    if (!eventMatch) return [];
    const sites: GasAnchorSite[] = [];
    const posRe = /<pos\b[^<>]*>/gi;
    let idx = 1;
    for (const m of eventMatch[1].matchAll(posRe)) {
      const x = Number(/\bx="([^"]+)"/i.exec(m[0])?.[1]);
      const z = Number(/\bz="([^"]+)"/i.exec(m[0])?.[1]);
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      sites.push({ name: `Dynamic Gas #${idx++}`, x, z, radius: 100 });
    }
    return sites;
  } catch {
    return [];
  }
}

export function parseExpansionRoamingLocations(raw: {
  RoamingLocations?: ExpansionRoamingLocationRaw[];
}): MapOverlayLayerDto | null {
  if (!Array.isArray(raw.RoamingLocations)) return null;

  const circles: MapOverlayCircleDto[] = [];
  const groupCounts = new Map<string, { color: string; count: number }>();

  for (let i = 0; i < raw.RoamingLocations.length; i++) {
    const loc = raw.RoamingLocations[i];
    if (loc.Enabled === 0) continue;
    const pos = toWorldPoint(loc.Position);
    const radius = loc.Radius;
    if (!pos || typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
      continue;
    }
    const { group, color } = classifyRoamingType(loc.Type);
    const prev = groupCounts.get(group);
    groupCounts.set(group, { color, count: (prev?.count ?? 0) + 1 });

    const name = loc.Name?.trim();
    const label = name || `AI Zone #${i + 1}`;
    const details = [loc.Type ? `Type: ${loc.Type}` : null, `Radius: ${Math.round(radius)} m`]
      .filter(Boolean)
      .join(' · ');
    circles.push({
      id: `roaming-${i}`,
      label,
      ...(name ? {} : { labelKey: 'aiZoneN', labelIndex: i + 1 }),
      details,
      color,
      x: pos.x,
      z: pos.z,
      radius,
    });
  }

  if (circles.length === 0) return null;

  return {
    id: 'expansion-roaming',
    label: 'AI Roaming',
    labelKey: 'aiRoaming',
    color: '#a855f7',
    count: circles.length,
    legend: buildLegend(groupCounts, ROAMING_GROUP_KEYS),
    polylines: [],
    circles,
    markers: [],
  };
}

export function parseExpansionSafeZones(raw: ExpansionSafeZoneRaw): MapOverlayLayerDto | null {
  if (raw.Enabled === 0 || !Array.isArray(raw.CircleZones)) return null;

  const circles: MapOverlayCircleDto[] = [];
  for (let i = 0; i < raw.CircleZones.length; i++) {
    const zone = raw.CircleZones[i];
    const center = toWorldPoint(zone.Center);
    const radius = zone.Radius;
    if (!center || typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
      continue;
    }
    circles.push({
      id: `safezone-${i}`,
      label: `Safe Zone #${i + 1}`,
      labelKey: 'safeZoneN',
      labelIndex: i + 1,
      details: `Radius: ${Math.round(radius)} m`,
      x: center.x,
      z: center.z,
      radius,
    });
  }

  if (circles.length === 0) return null;

  return {
    id: 'expansion-safezones',
    label: 'Safe Zones',
    labelKey: 'safeZones',
    color: '#38bdf8',
    count: circles.length,
    polylines: [],
    circles,
    markers: [],
  };
}

function readTraderZoneDir(dir: string | null): {
  circles: MapOverlayCircleDto[];
  zoneMarkers: MapOverlayMarkerDto[];
} {
  const circles: MapOverlayCircleDto[] = [];
  const zoneMarkers: MapOverlayMarkerDto[] = [];
  if (!dir) return { circles, zoneMarkers };

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
    const raw = readJsonSafe<ExpansionTraderZoneRaw>(path.join(dir, entry.name));
    const pos = raw ? toWorldPoint(raw.Position) : null;
    if (!raw || !pos) continue;

    const label = raw.m_DisplayName?.trim() || path.basename(entry.name, '.json');
    const hasRadius =
      typeof raw.Radius === 'number' && Number.isFinite(raw.Radius) && raw.Radius > 0;
    zoneMarkers.push({
      id: `trader-${entry.name}`,
      label,
      details: hasRadius ? `Trader zone (${Math.round(raw.Radius as number)} m)` : 'Trader zone',
      color: '#eab308',
      x: pos.x,
      z: pos.z,
    });
    if (hasRadius) {
      circles.push({
        id: `trader-radius-${entry.name}`,
        label,
        details: `Trader radius: ${Math.round(raw.Radius as number)} m`,
        color: '#eab308',
        x: pos.x,
        z: pos.z,
        radius: raw.Radius as number,
      });
    }
  }
  return { circles, zoneMarkers };
}

export function collectExpansionTraderZones(
  traderDirs: string[],
  traderNpcMarkers: MapOverlayMarkerDto[],
): MapOverlayLayerDto | null {
  const { circles, zoneMarkers } = readTraderZoneDir(firstExistingPath(traderDirs));
  const allMarkers = [...zoneMarkers, ...traderNpcMarkers];
  if (allMarkers.length === 0) return null;

  const legend: MapOverlayLegendItemDto[] = [];
  if (zoneMarkers.length > 0) {
    legend.push({
      label: 'Trader Zones',
      labelKey: 'traderZones',
      color: '#eab308',
      count: zoneMarkers.length,
    });
  }
  if (traderNpcMarkers.length > 0) {
    legend.push({
      label: 'Trader NPCs',
      labelKey: 'traderNpcs',
      color: '#f59e0b',
      count: traderNpcMarkers.length,
    });
  }

  return {
    id: 'expansion-traders',
    label: 'Traders',
    labelKey: 'traders',
    color: '#eab308',
    count: allMarkers.length,
    legend: legend.length > 1 ? legend : undefined,
    polylines: [],
    circles,
    markers: allMarkers,
  };
}
