import { existsSync } from 'node:fs';
import path from 'node:path';

import type {
  MapOverlayLayerDto,
  MapOverlayLegendItemDto,
  MapOverlayMarkerDto,
} from '@aegis/api-contracts';

import { readTextCapped } from './world-overlays-common';

interface EventCategoryDef {
  eventNames: string[];
  label: string;
  labelKey: string;
  color: string;
}

const WORLD_EVENT_CATEGORIES: EventCategoryDef[] = [
  { eventNames: ['StaticHeliCrash'], label: 'Heli Crash', labelKey: 'heliCrash', color: '#ef4444' },
  {
    eventNames: ['StaticMilitaryConvoy'],
    label: 'Convoy',
    labelKey: 'convoy',
    color: '#f97316',
  },
  {
    eventNames: ['StaticPoliceCar', 'StaticPoliceSituation'],
    label: 'Police',
    labelKey: 'police',
    color: '#3b82f6',
  },
  { eventNames: ['StaticTrain'], label: 'Train', labelKey: 'train', color: '#c084fc' },
];

const EVENT_LOOKUP = new Map<string, { label: string; labelKey: string; color: string }>();
for (const cat of WORLD_EVENT_CATEGORIES) {
  for (const name of cat.eventNames) {
    EVENT_LOOKUP.set(name.toLowerCase(), {
      label: cat.label,
      labelKey: cat.labelKey,
      color: cat.color,
    });
  }
}

function extractPosCoords(tag: string): { x: number; z: number } | null {
  const xRaw = /\bx="([^"]+)"/i.exec(tag)?.[1];
  const zRaw = /\bz="([^"]+)"/i.exec(tag)?.[1];
  const x = Number(xRaw);
  const z = Number(zRaw);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
}

export function parseVanillaWorldEventsXml(xml: string): MapOverlayLayerDto | null {
  const markers: MapOverlayMarkerDto[] = [];
  const counts = new Map<string, { color: string; count: number }>();

  const eventRe = /<event\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/event>/gi;
  const posRe = /<pos\b[^<>]*>/gi;

  for (const match of xml.matchAll(eventRe)) {
    const eventName = match[1].trim();
    const category = EVENT_LOOKUP.get(eventName.toLowerCase());
    if (!category) continue;

    let idx = 1;
    for (const posMatch of match[2].matchAll(posRe)) {
      const coords = extractPosCoords(posMatch[0]);
      if (!coords) continue;

      const prev = counts.get(category.label);
      counts.set(category.label, { color: category.color, count: (prev?.count ?? 0) + 1 });

      markers.push({
        id: `event-${eventName}-${idx++}`,
        label: category.label,
        labelKey: category.labelKey,
        details: `${eventName} · ${Math.round(coords.x)}, ${Math.round(coords.z)}`,
        color: category.color,
        x: coords.x,
        z: coords.z,
      });
    }
  }

  if (markers.length === 0) return null;

  const legend: MapOverlayLegendItemDto[] = [...counts.entries()]
    .map(([label, info]) => ({
      label,
      labelKey: WORLD_EVENT_CATEGORIES.find(c => c.label === label)?.labelKey,
      color: info.color,
      count: info.count,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    id: 'vanilla-world-events',
    label: 'World Events',
    labelKey: 'worldEvents',
    color: '#ef4444',
    count: markers.length,
    legend,
    polylines: [],
    circles: [],
    markers,
  };
}

export function parseVanillaPlayerSpawnsXml(xml: string): MapOverlayLayerDto | null {
  const freshMatch = /<fresh\b[^>]*>([\s\S]*?)<\/fresh>/i.exec(xml);
  const section = freshMatch ? freshMatch[1] : xml;

  const markers: MapOverlayMarkerDto[] = [];
  const posRe = /<pos\b[^<>]*>/gi;
  const groupRe = /<group\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/group>/gi;

  let foundGrouped = false;
  for (const gMatch of section.matchAll(groupRe)) {
    foundGrouped = true;
    const groupName = gMatch[1].trim();
    let idx = 1;
    for (const posMatch of gMatch[2].matchAll(posRe)) {
      const coords = extractPosCoords(posMatch[0]);
      if (!coords) continue;
      markers.push({
        id: `spawn-${groupName}-${idx++}`,
        label: `Fresh Spawn (${groupName})`,
        details: `${Math.round(coords.x)}, ${Math.round(coords.z)}`,
        color: '#10b981',
        x: coords.x,
        z: coords.z,
      });
    }
  }

  // Fallback for older flat <generator_posbubbles><pos .../></generator_posbubbles> format
  if (!foundGrouped) {
    let idx = 1;
    for (const posMatch of section.matchAll(posRe)) {
      const coords = extractPosCoords(posMatch[0]);
      if (!coords) continue;
      markers.push({
        id: `spawn-flat-${idx++}`,
        label: 'Fresh Spawn',
        labelKey: 'freshSpawn',
        details: `${Math.round(coords.x)}, ${Math.round(coords.z)}`,
        color: '#10b981',
        x: coords.x,
        z: coords.z,
      });
    }
  }

  if (markers.length === 0) return null;

  return {
    id: 'vanilla-player-spawns',
    label: 'Player Spawns',
    labelKey: 'playerSpawns',
    color: '#10b981',
    count: markers.length,
    polylines: [],
    circles: [],
    markers,
  };
}

/**
 * Reads vanilla `cfgeventspawns.xml` (Heli Crashes, Convoys, Police, Trains) and
 * `cfgplayerspawnpoints.xml` (Fresh player spawns) from the active mission folder.
 */
export function collectVanillaWorldOverlays(missionDir: string | null): MapOverlayLayerDto[] {
  if (!missionDir) return [];
  const layers: MapOverlayLayerDto[] = [];

  const eventSpawnsPath = path.join(missionDir, 'cfgeventspawns.xml');
  if (existsSync(eventSpawnsPath)) {
    try {
      const xml = readTextCapped(eventSpawnsPath);
      const layer = xml === null ? null : parseVanillaWorldEventsXml(xml);
      if (layer) layers.push(layer);
    } catch {
      // Ignore unreadable XML
    }
  }

  const playerSpawnsPath = path.join(missionDir, 'cfgplayerspawnpoints.xml');
  if (existsSync(playerSpawnsPath)) {
    try {
      const xml = readTextCapped(playerSpawnsPath);
      const layer = xml === null ? null : parseVanillaPlayerSpawnsXml(xml);
      if (layer) layers.push(layer);
    } catch {
      // Ignore unreadable XML
    }
  }

  return layers;
}
