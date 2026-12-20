import type { TFunction } from 'i18next';
import L from 'leaflet';
import { vi } from 'vitest';

import { i18n } from '@aegis/web/core/i18n';

import type { MapContext, MapGeometry } from '../components/map-layers/types';

export const geo: MapGeometry = { worldSizeMeters: 15360, tileSize: 256 };
export const t = i18n.t.bind(i18n) as TFunction;

/** Layer groups detached from any map: enough to read back what a renderer drew. */
export function fakeCtx() {
  const heatmap = { setPoints: vi.fn() };
  const ctx = {
    renderer: L.canvas(),
    grid: L.layerGroup(),
    zones: L.layerGroup(),
    overlays: L.layerGroup(),
    heatmap,
    lootPins: L.layerGroup(),
    landmarks: L.layerGroup(),
    events: L.layerGroup(),
    players: L.layerGroup(),
    measure: L.layerGroup(),
  };
  return { ctx: ctx as unknown as MapContext, heatmap, raw: ctx };
}

export function tooltipOf(layer: L.Layer): string {
  const content = (layer as L.Layer & { getTooltip(): L.Tooltip | undefined })
    .getTooltip()
    ?.getContent();
  return typeof content === 'string' ? content : '';
}

export function iconHtml(layer: L.Layer): string {
  const icon = (layer as L.Marker).options.icon as L.DivIcon;
  return String(icon.options.html);
}
