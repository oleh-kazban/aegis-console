import L from 'leaflet';

import type { MapLandmarkDto } from '@aegis/api-contracts';

import { dayzToLatLng } from '../../dayz-crs';

import { escapeHtml } from './escape-html';
import type { MapContext, MapGeometry } from './types';

export function renderLandmarks(
  ctx: MapContext,
  geo: MapGeometry,
  landmarks: MapLandmarkDto[],
  zoom: number,
): void {
  const group = ctx.landmarks;
  group.clearLayers();
  if (landmarks.length === 0) return;

  for (const lm of landmarks) {
    if (!lm.nativeName && (/^\d+$/.test(lm.name) || /^(LocalOffice_|ViewPoint_)/i.test(lm.id))) {
      continue;
    }
    if (!isLandmarkVisibleAtZoom(lm, zoom)) {
      continue;
    }

    const icon = L.divIcon({
      className: 'aegis-map-landmark',
      html: renderLandmarkHtml(lm, zoom),
      iconSize: [0, 0],
    });
    L.marker(dayzToLatLng(lm.x, lm.z, geo.worldSizeMeters, geo.tileSize), {
      icon,
      interactive: false,
    }).addTo(group);
  }
}

function isLandmarkVisibleAtZoom(lm: MapLandmarkDto, zoom: number): boolean {
  if (lm.type === 'Capital' || lm.type === 'City' || lm.type === 'Military') {
    return true;
  }
  if (lm.type === 'Village' || lm.type === 'Camp' || lm.type === 'Marine') {
    return zoom >= 2.5;
  }
  return zoom >= 3.5;
}

function renderLandmarkHtml(lm: MapLandmarkDto, zoom: number): string {
  const shadow = '0 1px 3px rgba(0,0,0,0.95),0 0 6px rgba(0,0,0,0.9)';
  const showNative =
    Boolean(lm.nativeName) &&
    lm.nativeName !== lm.name &&
    (lm.type === 'Capital' || (lm.type === 'City' && zoom >= 2.5));
  const nativeSub = showNative
    ? `<span style="display:block;font-size:9px;font-weight:400;opacity:0.75;letter-spacing:0.02em;">${escapeHtml(lm.nativeName ?? '')}</span>`
    : '';

  if (lm.type === 'Capital') {
    return `<div style="text-align:center;transform:translate(-50%,-50%);pointer-events:none;white-space:nowrap;font-size:13px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#ffffff;text-shadow:${shadow};">${escapeHtml(lm.name)}${nativeSub}</div>`;
  }
  if (lm.type === 'City' || lm.type === 'Military') {
    return `<div style="text-align:center;transform:translate(-50%,-50%);pointer-events:none;white-space:nowrap;font-size:12px;font-weight:700;color:#f8fafc;text-shadow:${shadow};">${escapeHtml(lm.name)}${nativeSub}</div>`;
  }
  if (lm.type === 'Hill') {
    return `<span style="transform:translate(-50%,-50%);display:inline-block;pointer-events:none;white-space:nowrap;font-size:10px;font-style:italic;font-weight:500;color:#fcd34d;text-shadow:${shadow};">▲ ${escapeHtml(lm.name)}</span>`;
  }
  if (lm.type === 'Marine') {
    return `<span style="transform:translate(-50%,-50%);display:inline-block;pointer-events:none;white-space:nowrap;font-size:10px;font-style:italic;font-weight:500;color:#7dd3fc;text-shadow:${shadow};">${escapeHtml(lm.name)}</span>`;
  }
  return `<span style="transform:translate(-50%,-50%);display:inline-block;pointer-events:none;white-space:nowrap;font-size:10px;font-weight:600;color:rgba(241,245,249,0.88);text-shadow:${shadow};">${escapeHtml(lm.name)}</span>`;
}
