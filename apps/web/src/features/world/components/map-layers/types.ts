import type L from 'leaflet';

import type { CanvasHeatmapLayer } from '../../heatmap-layer';

export interface MapGeometry {
  worldSizeMeters: number;
  tileSize: number;
}

export interface MapContext {
  map: L.Map;
  renderer: L.Canvas;
  grid: L.LayerGroup;
  zones: L.LayerGroup;
  overlays: L.LayerGroup;
  heatmap: CanvasHeatmapLayer;
  lootPins: L.LayerGroup;
  landmarks: L.LayerGroup;
  events: L.LayerGroup;
  players: L.LayerGroup;
  measure: L.LayerGroup;
}

export type LootOverlayMode = 'pins' | 'heatmap' | 'both';
