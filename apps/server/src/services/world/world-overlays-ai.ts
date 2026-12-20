import type {
  MapOverlayCircleDto,
  MapOverlayLayerDto,
  MapOverlayMarkerDto,
  MapOverlayPointDto,
  MapOverlayPolylineDto,
} from '@aegis/api-contracts';

import { buildLegend, type GasAnchorSite, toWorldPoint } from './world-overlays-common';

const FACTION_COLORS: Record<string, string> = {
  guards: '#38bdf8',
  west: '#22c55e',
  east: '#ef4444',
  raiders: '#f97316',
  bandits: '#f97316',
  shamans: '#eab308',
  mercenaries: '#a855f7',
  civilian: '#94a3b8',
  random: '#f43f5e',
};

const FALLBACK_COLORS = ['#ec4899', '#06b6d4', '#84cc16', '#f59e0b', '#8b5cf6'];

function colorForFaction(faction: string | undefined): string {
  const key = (faction ?? 'RANDOM').trim().toLowerCase();
  if (FACTION_COLORS[key]) return FACTION_COLORS[key];
  let hash = 0;
  // Math.imul by 1 wraps the sum to a signed 32-bit integer.
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash * 31 + key.charCodeAt(i), 1);
  return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length];
}

export interface ExpansionPatrolRaw {
  Name?: string;
  Faction?: string;
  Behaviour?: string;
  Loadout?: string;
  NumberOfAI?: number;
  NumberOfAIMax?: number;
  ObjectClassName?: string;
  Waypoints?: number[][];
}

function appendPatrolFeature(
  patrol: ExpansionPatrolRaw,
  index: number,
  acc: {
    polylines: MapOverlayPolylineDto[];
    markers: MapOverlayMarkerDto[];
    factionCounts: Map<string, { color: string; count: number }>;
  },
): void {
  if (patrol.ObjectClassName && patrol.ObjectClassName.trim().length > 0) return;
  if (!Array.isArray(patrol.Waypoints) || patrol.Waypoints.length === 0) return;

  const points = patrol.Waypoints.map(toWorldPoint).filter(
    (pt): pt is MapOverlayPointDto => pt !== null,
  );
  if (points.length === 0) return;

  const faction = patrol.Faction?.trim() || 'RANDOM';
  const color = colorForFaction(faction);
  const prev = acc.factionCounts.get(faction);
  acc.factionCounts.set(faction, { color, count: (prev?.count ?? 0) + 1 });

  const name = patrol.Name?.trim();
  const label = name || `AI Patrol #${index + 1}`;
  const labelRef = name ? {} : { labelKey: 'aiPatrolN', labelIndex: index + 1 };
  const aiCount = formatAiCount(patrol.NumberOfAI, patrol.NumberOfAIMax);
  const details = [
    `Faction: ${faction}`,
    patrol.Behaviour ? `Mode: ${patrol.Behaviour}` : null,
    aiCount ? `AI: ${aiCount}` : null,
    patrol.Loadout ? `Loadout: ${patrol.Loadout}` : null,
    `${points.length} wp`,
  ]
    .filter(Boolean)
    .join(' · ');

  if (points.length >= 2) {
    acc.polylines.push({
      id: `patrol-${index}`,
      label,
      ...labelRef,
      details,
      color,
      points,
      closed: patrol.Behaviour === 'LOOP',
    });
  } else {
    acc.markers.push({
      id: `patrol-${index}`,
      label,
      ...labelRef,
      details,
      color,
      x: points[0].x,
      z: points[0].z,
    });
  }
}

function buildStaticGasMarker(
  patrol: ExpansionPatrolRaw,
  site: GasAnchorSite,
  indices: { sIdx: number; pIdx: number; total: number },
  factionCounts: Map<string, { color: string; count: number }>,
): MapOverlayMarkerDto {
  const faction = patrol.Faction?.trim() || 'RANDOM';
  const color = colorForFaction(faction);
  const prev = factionCounts.get(faction);
  factionCounts.set(faction, { color, count: (prev?.count ?? 0) + 1 });

  const angle = (indices.pIdx / indices.total) * Math.PI * 2;
  const offset = indices.total > 1 ? 55 : 0;
  const aiCount = formatAiCount(patrol.NumberOfAI, patrol.NumberOfAIMax);
  const details = [
    `Static Gas (${site.name})`,
    `Faction: ${faction}`,
    patrol.Behaviour ? `Mode: ${patrol.Behaviour}` : null,
    aiCount ? `AI: ${aiCount}` : null,
    patrol.Loadout ? `Loadout: ${patrol.Loadout}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    id: `gas-static-${indices.sIdx}-${indices.pIdx}`,
    label: patrol.Name?.trim() || `Static Gas Squad #${indices.pIdx + 1}`,
    ...(patrol.Name?.trim() ? {} : { labelKey: 'staticGasSquadN', labelIndex: indices.pIdx + 1 }),
    details,
    color,
    x: Math.round((site.x + Math.cos(angle) * offset) * 10) / 10,
    z: Math.round((site.z + Math.sin(angle) * offset) * 10) / 10,
  };
}

function appendStaticGasPatrols(
  patrols: ExpansionPatrolRaw[],
  staticSites: GasAnchorSite[],
  acc: {
    polylines: MapOverlayPolylineDto[];
    markers: MapOverlayMarkerDto[];
    factionCounts: Map<string, { color: string; count: number }>;
  },
): void {
  if (staticSites.length === 0) return;
  const staticPatrols = patrols.filter(
    p => p.ObjectClassName?.trim().toLowerCase() === 'contaminatedarea_static',
  );
  if (staticPatrols.length === 0) return;

  for (let sIdx = 0; sIdx < staticSites.length; sIdx++) {
    for (let pIdx = 0; pIdx < staticPatrols.length; pIdx++) {
      acc.markers.push(
        buildStaticGasMarker(
          staticPatrols[pIdx],
          staticSites[sIdx],
          { sIdx, pIdx, total: staticPatrols.length },
          acc.factionCounts,
        ),
      );
    }
  }
}

export function buildDynamicGasAiLayer(
  patrols: ExpansionPatrolRaw[],
  dynamicSites: GasAnchorSite[],
): MapOverlayLayerDto | null {
  if (dynamicSites.length === 0) return null;
  const dynamicPatrols = patrols.filter(
    p => p.ObjectClassName?.trim().toLowerCase() === 'contaminatedarea_dynamic',
  );
  if (dynamicPatrols.length === 0) return null;

  const squadSummary = dynamicPatrols
    .map(p => `${p.Name?.trim() || 'NBC Squad'} (${p.Faction?.trim() || 'RANDOM'})`)
    .join(' · ');

  const circles: MapOverlayCircleDto[] = dynamicSites.map((site, i) => ({
    id: `gas-dyn-${i}`,
    label: site.name,
    details: `Dynamic Gas AI: ${squadSummary}`,
    color: '#eab308',
    x: site.x,
    z: site.z,
    radius: site.radius,
  }));

  return {
    id: 'expansion-dynamic-gas-ai',
    label: 'Dynamic Gas AI',
    labelKey: 'dynamicGasAi',
    color: '#eab308',
    count: circles.length,
    polylines: [],
    circles,
    markers: [],
  };
}

export function parseExpansionPatrols(
  raw: {
    Enabled?: number;
    Patrols?: ExpansionPatrolRaw[];
  },
  staticGasSites: GasAnchorSite[] = [],
): MapOverlayLayerDto | null {
  if (raw.Enabled === 0 || !Array.isArray(raw.Patrols)) return null;

  const acc = {
    polylines: [] as MapOverlayPolylineDto[],
    markers: [] as MapOverlayMarkerDto[],
    factionCounts: new Map<string, { color: string; count: number }>(),
  };

  for (let i = 0; i < raw.Patrols.length; i++) {
    appendPatrolFeature(raw.Patrols[i], i, acc);
  }
  appendStaticGasPatrols(raw.Patrols, staticGasSites, acc);

  const count = acc.polylines.length + acc.markers.length;
  if (count === 0) return null;

  return {
    id: 'expansion-patrols',
    label: 'AI Patrols',
    labelKey: 'aiPatrols',
    color: '#f43f5e',
    count,
    legend: buildLegend(acc.factionCounts),
    polylines: acc.polylines,
    circles: [],
    markers: acc.markers,
  };
}

function formatAiCount(minAi: number | undefined, maxAi: number | undefined): string | null {
  if (typeof minAi !== 'number' || !Number.isFinite(minAi)) return null;
  if (typeof maxAi === 'number' && Number.isFinite(maxAi) && maxAi > minAi) {
    return `${minAi}–${maxAi}`;
  }
  return String(minAi);
}
