import path from 'node:path';

import type { MapOverlayLayerDto } from '@aegis/api-contracts';

import {
  collectExpansionAirdrops,
  collectExpansionQuestNpcs,
  collectExpansionTraderNpcs,
} from './world-expansion-extras';
import {
  buildDynamicGasAiLayer,
  type ExpansionPatrolRaw,
  parseExpansionPatrols,
} from './world-overlays-ai';
import { loadJsonFile, loadJsonOverlay } from './world-overlays-common';
import {
  collectExpansionTraderZones,
  type ExpansionRoamingLocationRaw,
  type ExpansionSafeZoneRaw,
  parseExpansionRoamingLocations,
  parseExpansionSafeZones,
  readDynamicGasSites,
  readStaticGasSites,
} from './world-overlays-zones';
import { collectVanillaWorldOverlays } from './world-vanilla-overlays';

export { buildDynamicGasAiLayer, parseExpansionPatrols };
export { parseExpansionRoamingLocations, parseExpansionSafeZones };

/**
 * Auto-detects optional mod map overlays (currently DayZ Expansion AI Patrols,
 * Dynamic Gas AI, AI Roaming, Safe Zones, and Trader Zones) from disk.
 * Returns `[]` on vanilla servers.
 */
export function collectServerMapOverlays(
  missionDir: string | null,
  profileDir: string | null,
): MapOverlayLayerDto[] {
  const staticGasSites = readStaticGasSites(missionDir);
  const dynamicGasSites = readDynamicGasSites(missionDir);

  const patrolRaw = loadJsonFile<{ Enabled?: number; Patrols?: ExpansionPatrolRaw[] }>([
    missionDir ? path.join(missionDir, 'expansion', 'settings', 'AIPatrolSettings.json') : '',
    profileDir ? path.join(profileDir, 'ExpansionMod', 'Settings', 'AIPatrolSettings.json') : '',
  ]);
  const patrolLayer = patrolRaw ? parseExpansionPatrols(patrolRaw, staticGasSites) : null;
  const dynamicGasAiLayer =
    patrolRaw && patrolRaw.Enabled !== 0 && Array.isArray(patrolRaw.Patrols)
      ? buildDynamicGasAiLayer(patrolRaw.Patrols, dynamicGasSites)
      : null;

  const roamingLayer = loadJsonOverlay<{ RoamingLocations?: ExpansionRoamingLocationRaw[] }>(
    [
      missionDir ? path.join(missionDir, 'expansion', 'settings', 'AILocationSettings.json') : '',
      profileDir
        ? path.join(profileDir, 'ExpansionMod', 'Settings', 'AILocationSettings.json')
        : '',
    ],
    parseExpansionRoamingLocations,
  );

  const safeZoneLayer = loadJsonOverlay<ExpansionSafeZoneRaw>(
    [
      missionDir ? path.join(missionDir, 'expansion', 'settings', 'SafeZoneSettings.json') : '',
      profileDir ? path.join(profileDir, 'ExpansionMod', 'Settings', 'SafeZoneSettings.json') : '',
    ],
    parseExpansionSafeZones,
  );

  const traderNpcs = collectExpansionTraderNpcs(missionDir, profileDir);
  const traderLayer = collectExpansionTraderZones(
    [
      missionDir ? path.join(missionDir, 'expansion', 'traderzones') : '',
      profileDir ? path.join(profileDir, 'ExpansionMod', 'Traders') : '',
    ].filter(Boolean),
    traderNpcs,
  );
  const questNpcLayer = collectExpansionQuestNpcs(missionDir, profileDir);
  const airdropLayer = collectExpansionAirdrops(missionDir);

  const vanillaLayers = collectVanillaWorldOverlays(missionDir);

  return [
    ...vanillaLayers,
    patrolLayer,
    dynamicGasAiLayer,
    roamingLayer,
    safeZoneLayer,
    traderLayer,
    questNpcLayer,
    airdropLayer,
  ].filter((layer): layer is MapOverlayLayerDto => layer !== null);
}
