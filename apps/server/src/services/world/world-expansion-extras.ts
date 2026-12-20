import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import type {
  MapOverlayCircleDto,
  MapOverlayLayerDto,
  MapOverlayMarkerDto,
} from '@aegis/api-contracts';

import { readJsonSafe, readTextCapped } from './world-overlays-common';

interface ExpansionAirdropRaw {
  Enabled?: number;
  MissionName?: string;
  Container?: string;
  DropLocation?: {
    x?: number;
    z?: number;
    Name?: string;
    Radius?: number;
  };
}

interface ExpansionQuestNpcRaw {
  Active?: number;
  NPCName?: string;
  ClassName?: string;
  NPCFaction?: string;
  Position?: number[];
}

function firstExistingDir(candidates: string[]): string | null {
  for (const dir of candidates) {
    if (dir && existsSync(dir)) return dir;
  }
  return null;
}

/**
 * Parses Expansion `traders/*.map` lines:
 * `ClassName.TraderRole|X Y_alt Z_north|yaw pitch roll|name:DisplayName,loadout:...`
 */
export function parseExpansionTraderMapText(text: string): MapOverlayMarkerDto[] {
  const markers: MapOverlayMarkerDto[] = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    const parts = line.split('|');
    if (parts.length < 2) continue;

    const coords = parts[1].trim().split(/\s+/).map(Number);
    if (coords.length < 3 || coords.some(n => !Number.isFinite(n))) continue;
    const x = Math.round(coords[0] * 10) / 10;
    const z = Math.round(coords[2] * 10) / 10;
    if (x <= 10 && z <= 10) continue;

    const roleRaw = parts[0].trim();
    const dotIdx = roleRaw.indexOf('.');
    const role = dotIdx !== -1 ? roleRaw.slice(dotIdx + 1).replace(/_/g, ' ') : roleRaw;
    const meta = parts[3] ?? '';
    const nameMatch = /\bname:([^,]+)/i.exec(meta)?.[1]?.trim();

    markers.push({
      id: `trader-npc-${i}`,
      label: nameMatch ? `${nameMatch} (${role})` : role,
      details: `Trader NPC · ${Math.round(x)}, ${Math.round(z)}`,
      color: '#f59e0b',
      x,
      z,
    });
  }

  return markers;
}

export function collectExpansionTraderNpcs(
  missionDir: string | null,
  profileDir: string | null,
): MapOverlayMarkerDto[] {
  const dir = firstExistingDir([
    missionDir ? path.join(missionDir, 'expansion', 'traders') : '',
    profileDir ? path.join(profileDir, 'ExpansionMod', 'Traders') : '',
  ]);
  if (!dir) return [];

  const markers: MapOverlayMarkerDto[] = [];
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.map')) continue;
      const content = readTextCapped(path.join(dir, entry.name));
      if (content === null) continue;
      markers.push(...parseExpansionTraderMapText(content));
    }
  } catch {
    return [];
  }
  return markers;
}

export function parseExpansionQuestNpc(
  raw: ExpansionQuestNpcRaw,
  fallbackId: string,
): MapOverlayMarkerDto | null {
  if (raw.Active === 0) return null;
  const pos = raw.Position;
  if (!Array.isArray(pos) || pos.length < 2) return null;
  const x = pos[0];
  const z = pos.length >= 3 ? pos[2] : pos[1];
  if (
    typeof x !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(z)
  ) {
    return null;
  }
  if (x <= 10 && z <= 10) return null;

  const label = raw.NPCName?.trim() || fallbackId.replace(/_/g, ' ');
  const details = [
    'Quest NPC',
    raw.NPCFaction ? `Faction: ${raw.NPCFaction}` : null,
    `${Math.round(x)}, ${Math.round(z)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    id: `quest-npc-${fallbackId}`,
    label,
    details,
    color: '#ec4899',
    x: Math.round(x * 10) / 10,
    z: Math.round(z * 10) / 10,
  };
}

export function collectExpansionQuestNpcs(
  missionDir: string | null,
  profileDir: string | null,
): MapOverlayLayerDto | null {
  const dir = firstExistingDir([
    profileDir ? path.join(profileDir, 'ExpansionMod', 'Quests', 'NPCs') : '',
    missionDir ? path.join(missionDir, 'expansion', 'quests', 'npcs') : '',
  ]);
  if (!dir) return null;

  const markers: MapOverlayMarkerDto[] = [];
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
      const raw = readJsonSafe<ExpansionQuestNpcRaw>(path.join(dir, entry.name));
      if (!raw) continue;
      const marker = parseExpansionQuestNpc(raw, path.basename(entry.name, '.json'));
      if (marker) markers.push(marker);
    }
  } catch {
    return null;
  }

  if (markers.length === 0) return null;

  return {
    id: 'expansion-quest-npcs',
    label: 'Quest NPCs',
    labelKey: 'questNpcs',
    color: '#ec4899',
    count: markers.length,
    polylines: [],
    circles: [],
    markers,
  };
}

export function parseExpansionAirdrop(
  raw: ExpansionAirdropRaw,
  fallbackId: string,
): { circle: MapOverlayCircleDto; marker: MapOverlayMarkerDto } | null {
  if (raw.Enabled === 0) return null;
  const loc = raw.DropLocation;
  if (!loc || typeof loc.x !== 'number' || typeof loc.z !== 'number') return null;
  if (!Number.isFinite(loc.x) || !Number.isFinite(loc.z)) return null;
  if (loc.x <= 10 && loc.z <= 10) return null;

  const x = Math.round(loc.x * 10) / 10;
  const z = Math.round(loc.z * 10) / 10;
  const radius =
    typeof loc.Radius === 'number' && Number.isFinite(loc.Radius) && loc.Radius > 0
      ? loc.Radius
      : 100;
  const label = loc.Name?.trim() || raw.MissionName?.trim() || fallbackId;
  const details = [
    'Airdrop Zone',
    raw.Container ? `Container: ${raw.Container}` : null,
    `Radius: ${Math.round(radius)} m`,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    circle: { id: `airdrop-zone-${fallbackId}`, label, details, color: '#06b6d4', x, z, radius },
    marker: { id: `airdrop-pin-${fallbackId}`, label, details, color: '#06b6d4', x, z },
  };
}

export function collectExpansionAirdrops(missionDir: string | null): MapOverlayLayerDto | null {
  if (!missionDir) return null;
  const missionsDir = path.join(missionDir, 'expansion', 'missions');
  if (!existsSync(missionsDir)) return null;

  const circles: MapOverlayCircleDto[] = [];
  const markers: MapOverlayMarkerDto[] = [];
  try {
    for (const entry of readdirSync(missionsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^Airdrop_.*\.json$/i.test(entry.name)) continue;
      const raw = readJsonSafe<ExpansionAirdropRaw>(path.join(missionsDir, entry.name));
      if (!raw) continue;
      const parsed = parseExpansionAirdrop(raw, path.basename(entry.name, '.json'));
      if (!parsed) continue;
      circles.push(parsed.circle);
      markers.push(parsed.marker);
    }
  } catch {
    return null;
  }

  if (markers.length === 0) return null;

  return {
    id: 'expansion-airdrops',
    label: 'Airdrops',
    labelKey: 'airdrops',
    color: '#06b6d4',
    count: markers.length,
    polylines: [],
    circles,
    markers,
  };
}
