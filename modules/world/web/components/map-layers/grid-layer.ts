import L from 'leaflet';

import { dayzToLatLng } from '../../dayz-crs';

import type { MapContext, MapGeometry } from './types';

export function renderGrid(ctx: MapContext, geo: MapGeometry, show: boolean): void {
  const { grid: group, renderer } = ctx;
  const { worldSizeMeters, tileSize } = geo;
  group.clearLayers();
  if (!show) return;

  const step = 1000;
  const style: L.PolylineOptions = {
    color: 'rgba(255, 255, 255, 0.22)',
    weight: 1,
    interactive: false,
    renderer,
  };

  for (let m = step; m < worldSizeMeters; m += step) {
    L.polyline(
      [
        dayzToLatLng(m, 0, worldSizeMeters, tileSize),
        dayzToLatLng(m, worldSizeMeters, worldSizeMeters, tileSize),
      ],
      style,
    ).addTo(group);
    L.polyline(
      [
        dayzToLatLng(0, m, worldSizeMeters, tileSize),
        dayzToLatLng(worldSizeMeters, m, worldSizeMeters, tileSize),
      ],
      style,
    ).addTo(group);
  }
}
