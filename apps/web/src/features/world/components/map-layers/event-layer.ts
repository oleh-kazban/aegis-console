import type { TFunction } from 'i18next';
import L from 'leaflet';

import type { TacticalEventDto } from '@aegis/api-contracts';

import { dayzToLatLng } from '../../dayz-crs';

import { escapeHtml } from './escape-html';
import type { MapContext, MapGeometry } from './types';

const EVENT_COLORS: Record<TacticalEventDto['type'], string> = {
  kill: '#ef4444',
  hit: '#f59e0b',
  suicide: '#a855f7',
  death: '#64748b',
};

export function renderEvents(
  ctx: MapContext,
  geo: MapGeometry,
  events: TacticalEventDto[],
  t: TFunction,
): void {
  const { events: group, renderer } = ctx;
  group.clearLayers();

  for (const ev of events) {
    const pos = dayzToLatLng(ev.x, ev.z, geo.worldSizeMeters, geo.tileSize);
    const color = EVENT_COLORS[ev.type];
    const details = [
      ev.otherPlayerName ? `${ev.playerName} ← ${ev.otherPlayerName}` : ev.playerName,
      ev.weapon ? t('world.map.tooltip.weapon', { value: ev.weapon }) : null,
      ev.distance !== null
        ? t('world.map.tooltip.distance', { value: Math.round(ev.distance) })
        : null,
      ev.timestamp,
    ]
      .filter(Boolean)
      .join(' · ');

    const kindLabel = escapeHtml(t(`world.map.event.${ev.type}`));
    L.circleMarker(pos, {
      radius: 5,
      color,
      fillColor: color,
      fillOpacity: 0.85,
      weight: 1.5,
      renderer,
    })
      .bindTooltip(`<strong>${kindLabel}</strong> — ${escapeHtml(details)}`, {
        direction: 'top',
      })
      .addTo(group);
  }
}
