import type { TFunction } from 'i18next';
import L from 'leaflet';

import type { LootSpawnPointDto } from '@aegis/api-contracts';

import { dayzToLatLng } from '../../dayz-crs';

import { escapeHtml } from './escape-html';
import type { LootOverlayMode, MapContext, MapGeometry } from './types';

export function renderLoot(
  ctx: MapContext,
  geo: MapGeometry,
  lootPoints: LootSpawnPointDto[],
  { mode, t }: { mode: LootOverlayMode; t: TFunction },
): void {
  const { lootPins: pinsGroup, heatmap, renderer } = ctx;
  const { worldSizeMeters, tileSize } = geo;
  pinsGroup.clearLayers();

  const showHeat = mode === 'heatmap' || mode === 'both';
  const showPins = mode === 'pins' || mode === 'both';

  if (showHeat) {
    heatmap.setPoints(
      lootPoints.map(pt => {
        const [lat, lng] = dayzToLatLng(pt.x, pt.z, worldSizeMeters, tileSize);
        return { lat, lng, weight: pt.weight };
      }),
    );
  } else {
    heatmap.setPoints([]);
  }

  if (showPins) {
    for (const pt of lootPoints) {
      const pos = dayzToLatLng(pt.x, pt.z, worldSizeMeters, tileSize);
      L.circleMarker(pos, {
        radius: Math.min(7, 3 + Math.log2(pt.weight + 1)),
        color: '#f97316',
        fillColor: '#fb923c',
        fillOpacity: 0.78,
        weight: 1,
        renderer,
      })
        .bindTooltip(
          `<div style="font-size:12px;"><strong>${escapeHtml(pt.group)}</strong><br/>${escapeHtml(pt.usages.join(', '))}<br/><span style="opacity:0.8;">${Math.round(pt.x)}, ${Math.round(pt.z)} · ${escapeHtml(t('world.map.tooltip.points', { value: pt.weight }))}</span></div>`,
          { direction: 'top' },
        )
        .addTo(pinsGroup);
    }
  }
}
