import { type RefObject, useEffect, useRef, useState } from 'react';

import L from 'leaflet';

import type { MapPackManifestDto } from '@aegis/api-contracts';

import { AuthTileLayer } from '../auth-tile-layer';
import { dayzMapBounds, latLngToDayz } from '../dayz-crs';
import { CanvasHeatmapLayer } from '../heatmap-layer';

import type { MapContext } from './map-layers/types';

import 'leaflet/dist/leaflet.css';

export interface MapCoords {
  x: number;
  z: number;
}

interface UseLeafletMapParams {
  pack: MapPackManifestDto;
  activeLayerId: string;
  containerRef: RefObject<HTMLDivElement | null>;
  onCoordsClick: (coords: MapCoords) => void;
}

export interface UseLeafletMapResult {
  ctx: MapContext | null;
  currentZoom: number;
  cursorCoords: MapCoords | null;
  coverZoomRef: RefObject<number>;
}

const removedMaps = new WeakSet<L.Map>();

/** Creates the Leaflet map (CRS, base layers, resize handling, cleanup) for one map pack. */
export function useLeafletMap({
  pack,
  activeLayerId,
  containerRef,
  onCoordsClick,
}: UseLeafletMapParams): UseLeafletMapResult {
  const [ctx, setCtx] = useState<MapContext | null>(null);
  const [currentZoom, setCurrentZoom] = useState(pack.minZoom);
  const [cursorCoords, setCursorCoords] = useState<MapCoords | null>(null);
  const coverZoomRef = useRef(pack.minZoom);
  const onCoordsClickRef = useRef(onCoordsClick);
  useEffect(() => {
    onCoordsClickRef.current = onCoordsClick;
  }, [onCoordsClick]);

  // 1. Initialize Leaflet map instance whenever pack changes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const bounds = dayzMapBounds(pack.tileSize);
    const renderer = L.canvas({ padding: 0.5 });

    const computeCoverZoom = (): number => {
      const w = Math.max(container.clientWidth, pack.tileSize);
      const h = Math.max(container.clientHeight, pack.tileSize);
      const raw = Math.log2(Math.max(w, h) / pack.tileSize);
      // Round up to nearest 0.25 zoom step so the map always fills 100% of the viewport with zero margin
      const snapped = Math.ceil(raw * 4) / 4;
      return Math.min(pack.maxZoom, Math.max(pack.minZoom, snapped));
    };

    const initialZoom = computeCoverZoom();
    coverZoomRef.current = initialZoom;

    const map = L.map(container, {
      crs: L.CRS.Simple,
      minZoom: initialZoom,
      maxZoom: pack.maxZoom,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      attributionControl: false,
      preferCanvas: true,
      maxBounds: bounds,
      maxBoundsViscosity: 1.0,
    });

    map.setView([-pack.tileSize / 2, pack.tileSize / 2], initialZoom, { animate: false });

    const syncCoverZoom = () => {
      const nextMin = computeCoverZoom();
      coverZoomRef.current = nextMin;
      map.invalidateSize({ animate: false });
      map.setMinZoom(nextMin);
      if (map.getZoom() < nextMin) {
        map.setZoom(nextMin, { animate: false });
      }
      setCurrentZoom(map.getZoom());
    };

    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncCoverZoom);
    resizeObserver?.observe(container);

    map.on('zoomend', () => {
      setCurrentZoom(map.getZoom());
    });

    const mapCtx: MapContext = {
      map,
      renderer,
      grid: L.layerGroup().addTo(map),
      zones: L.layerGroup().addTo(map),
      overlays: L.layerGroup().addTo(map),
      heatmap: new CanvasHeatmapLayer([]).addTo(map),
      lootPins: L.layerGroup().addTo(map),
      landmarks: L.layerGroup().addTo(map),
      events: L.layerGroup().addTo(map),
      players: L.layerGroup().addTo(map),
      measure: L.layerGroup().addTo(map),
    };

    const toWorld = (event: L.LeafletMouseEvent): MapCoords | null => {
      const coords = latLngToDayz(
        event.latlng.lat,
        event.latlng.lng,
        pack.worldSizeMeters,
        pack.tileSize,
      );
      if (
        coords.x < 0 ||
        coords.x > pack.worldSizeMeters ||
        coords.z < 0 ||
        coords.z > pack.worldSizeMeters
      ) {
        return null;
      }
      return { x: Math.round(coords.x), z: Math.round(coords.z) };
    };

    map.on('mousemove', (event: L.LeafletMouseEvent) => setCursorCoords(toWorld(event)));
    map.on('mouseout', () => setCursorCoords(null));
    map.on('click', (event: L.LeafletMouseEvent) => {
      const coords = toWorld(event);
      if (coords) onCoordsClickRef.current(coords);
    });

    setCtx(mapCtx);

    return () => {
      resizeObserver?.disconnect();
      removedMaps.add(map);
      map.remove();
      setCtx(null);
    };
  }, [containerRef, pack.id, pack.minZoom, pack.maxZoom, pack.tileSize, pack.worldSizeMeters]);

  // 2. Swap authenticated tile layer when activeLayerId changes
  const map = ctx?.map;
  useEffect(() => {
    // In the commit that replaces the map, this effect still holds the removed one.
    if (!map || removedMaps.has(map)) return;
    const layer = new AuthTileLayer({
      mapId: pack.id,
      layerId: activeLayerId,
      revision: pack.generatedAt ?? '0',
      tileSize: pack.tileSize,
      minZoom: pack.minZoom,
      maxZoom: pack.maxZoom,
      noWrap: true,
      bounds: dayzMapBounds(pack.tileSize),
    });
    layer.addTo(map);

    return () => {
      map.removeLayer(layer);
    };
  }, [map, pack.id, pack.generatedAt, pack.minZoom, pack.maxZoom, pack.tileSize, activeLayerId]);

  return { ctx, currentZoom, cursorCoords, coverZoomRef };
}
