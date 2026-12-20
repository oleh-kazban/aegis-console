import type { TFunction } from 'i18next';
import L from 'leaflet';

import { dayzDistanceMeters, dayzToLatLng } from '../../dayz-crs';

import type { MapContext, MapGeometry } from './types';

export interface MeasurePoint {
  x: number;
  z: number;
}

export function renderMeasure(
  ctx: MapContext,
  geo: MapGeometry,
  points: MeasurePoint[],
  t: TFunction,
): void {
  const { measure: group, renderer } = ctx;
  group.clearLayers();
  if (points.length === 0) return;

  const latLngs = points.map(p => dayzToLatLng(p.x, p.z, geo.worldSizeMeters, geo.tileSize));
  for (const pt of latLngs) {
    L.circleMarker(pt, {
      radius: 5,
      color: '#38bdf8',
      fillColor: '#ffffff',
      fillOpacity: 1,
      weight: 2,
      renderer,
    }).addTo(group);
  }
  if (latLngs.length === 2) {
    const dist = dayzDistanceMeters(points[0], points[1]);
    L.polyline(latLngs, {
      color: '#38bdf8',
      weight: 2,
      dashArray: '6 4',
      renderer,
    })
      .bindTooltip(
        dist >= 1000
          ? t('world.map.tooltip.kilometers', { value: (dist / 1000).toFixed(2) })
          : t('world.map.tooltip.distance', { value: Math.round(dist) }),
        { permanent: true, direction: 'center' },
      )
      .addTo(group);
  }
}
