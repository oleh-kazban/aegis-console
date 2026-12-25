import type { TFunction } from 'i18next';
import L from 'leaflet';

import type { LootEffectZoneDto, MapOverlayLayerDto } from '../../../contracts';
import { dayzToLatLng, metersToCrsRadius } from '../../dayz-crs';
import { overlayLabel } from '../../overlay-label';

import { escapeHtml } from './escape-html';
import type { MapContext, MapGeometry } from './types';

export function renderZones(
  ctx: MapContext,
  geo: MapGeometry,
  zones: LootEffectZoneDto[],
  t: TFunction<'world'>,
): void {
  const { zones: group, renderer } = ctx;
  group.clearLayers();

  for (const zone of zones) {
    const center = dayzToLatLng(zone.x, zone.z, geo.worldSizeMeters, geo.tileSize);
    const radius = metersToCrsRadius(zone.radius, geo.worldSizeMeters, geo.tileSize);
    L.circle(center, {
      radius,
      color: '#a3e635',
      fillColor: '#84cc16',
      fillOpacity: 0.24,
      weight: 2,
      dashArray: '5 4',
      renderer,
    })
      .bindTooltip(
        `${escapeHtml(zone.name)} (${escapeHtml(t('map.tooltip.distance', { value: Math.round(zone.radius) }))})`,
        { direction: 'top' },
      )
      .addTo(group);
  }
}

export function renderOverlays(
  ctx: MapContext,
  geo: MapGeometry,
  overlays: MapOverlayLayerDto[],
  opts: { enabled: Record<string, boolean>; t: TFunction<'world'> },
): void {
  ctx.overlays.clearLayers();
  for (const layer of overlays) {
    if (!opts.enabled[layer.id]) continue;
    renderOverlayLayer(ctx, geo, layer, opts.t);
  }
}

function tooltipHtml(label: string, details: string | null | undefined): string {
  return details
    ? `<strong>${escapeHtml(label)}</strong><br/>${escapeHtml(details)}`
    : `<strong>${escapeHtml(label)}</strong>`;
}

function renderOverlayLayer(
  ctx: MapContext,
  geo: MapGeometry,
  layer: MapOverlayLayerDto,
  t: TFunction<'world'>,
): void {
  const { overlays: group, renderer } = ctx;
  const { worldSizeMeters, tileSize } = geo;
  for (const circle of layer.circles) {
    const color = circle.color ?? layer.color;
    const center = dayzToLatLng(circle.x, circle.z, worldSizeMeters, tileSize);
    const radius = metersToCrsRadius(circle.radius, worldSizeMeters, tileSize);
    L.circle(center, {
      radius,
      color,
      fillColor: color,
      fillOpacity: 0.14,
      weight: 2,
      dashArray: '5 4',
      renderer,
    })
      .bindTooltip(tooltipHtml(overlayLabel(t, circle), circle.details), { direction: 'top' })
      .addTo(group);
  }

  for (const line of layer.polylines) {
    const color = line.color ?? layer.color;
    const latLngs = line.points.map(pt => dayzToLatLng(pt.x, pt.z, worldSizeMeters, tileSize));
    if (line.closed && latLngs.length >= 3) {
      latLngs.push(latLngs[0]);
    }
    const tip = tooltipHtml(overlayLabel(t, line), line.details);
    L.polyline(latLngs, {
      color,
      weight: 2.5,
      opacity: 0.9,
      dashArray: '6 4',
      renderer,
    })
      .bindTooltip(tip, { sticky: true })
      .addTo(group);

    for (const pt of latLngs) {
      L.circleMarker(pt, {
        radius: 3.5,
        color: '#ffffff',
        fillColor: color,
        fillOpacity: 1,
        weight: 1.5,
        renderer,
      })
        .bindTooltip(tip, { direction: 'top' })
        .addTo(group);
    }
  }

  for (const marker of layer.markers) {
    const color = marker.color ?? layer.color;
    const pos = dayzToLatLng(marker.x, marker.z, worldSizeMeters, tileSize);
    L.circleMarker(pos, {
      radius: 6,
      color: '#ffffff',
      fillColor: color,
      fillOpacity: 0.95,
      weight: 2,
      renderer,
    })
      .bindTooltip(tooltipHtml(overlayLabel(t, marker), marker.details), { direction: 'top' })
      .addTo(group);
  }
}
