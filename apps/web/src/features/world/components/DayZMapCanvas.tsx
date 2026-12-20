import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  LootEffectZoneDto,
  LootSpawnPointDto,
  MapLandmarkDto,
  MapOverlayLayerDto,
  MapPackManifestDto,
  TacticalEventDto,
  TacticalPlayerDto,
} from '@aegis/api-contracts';
import { notifyError } from '@aegis/web/core';

import { dayzToLatLng } from '../dayz-crs';

import { renderEvents } from './map-layers/event-layer';
import { renderGrid } from './map-layers/grid-layer';
import { renderLandmarks } from './map-layers/landmark-layer';
import { renderLoot } from './map-layers/loot-layer';
import { type MeasurePoint, renderMeasure } from './map-layers/measure-layer';
import { renderPlayers } from './map-layers/player-layer';
import type { LootOverlayMode } from './map-layers/types';
import { renderOverlays, renderZones } from './map-layers/zone-overlay-layer';
import { MapControlsBar } from './MapControlsBar';
import { MapCoordinateReadout } from './MapCoordinateReadout';
import { MapFooterBar } from './MapFooterBar';
import { type MapCoords, useLeafletMap } from './useLeafletMap';

export type { LootOverlayMode };

export interface DayZMapCanvasProps {
  pack: MapPackManifestDto;
  landmarks?: MapLandmarkDto[];
  players?: TacticalPlayerDto[];
  events?: TacticalEventDto[];
  lootPoints?: LootSpawnPointDto[];
  lootDisplayMode?: LootOverlayMode;
  zones?: LootEffectZoneDto[];
  overlays?: MapOverlayLayerDto[];
  focusTarget?: { x: number; z: number; key: number } | null;
  onSelectPlayer?: (playerId: string) => void;
  heightPx?: number;
}

export function DayZMapCanvas({
  pack,
  landmarks = [],
  players = [],
  events = [],
  lootPoints = [],
  lootDisplayMode = 'both',
  zones = [],
  overlays = [],
  focusTarget = null,
  onSelectPlayer,
  heightPx = 640,
}: DayZMapCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const defaultLayerId = useMemo(
    () => pack.layers.find(l => l.default)?.id ?? pack.layers[0]?.id ?? 'sat',
    [pack.layers],
  );
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const activeLayerId =
    selectedLayerId && pack.layers.some(l => l.id === selectedLayerId)
      ? selectedLayerId
      : defaultLayerId;
  const [showGrid, setShowGrid] = useState(true);
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [showPlayers, setShowPlayers] = useState(true);
  const [measuring, setMeasuring] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<MeasurePoint[]>([]);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [enabledOverlays, setEnabledOverlays] = useState<Record<string, boolean>>({});

  const copyTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  const onSelectPlayerRef = useRef(onSelectPlayer);
  useEffect(() => {
    onSelectPlayerRef.current = onSelectPlayer;
  }, [onSelectPlayer]);

  const handleCoordsClick = (coords: MapCoords) => {
    if (measuring) {
      setMeasurePoints(prev => (prev.length >= 2 ? [coords] : [...prev, coords]));
      return;
    }
    // navigator.clipboard is missing outside a secure context (plain HTTP on a LAN address).
    const write =
      navigator.clipboard?.writeText(`${coords.x}, ${coords.z}`) ??
      Promise.reject(new Error('no clipboard'));
    write.then(
      () => {
        setCopiedCoords(true);
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedCoords(false), 1600);
      },
      () => notifyError(t('shell.errorPage.copyFailed'), `${coords.x}, ${coords.z}`),
    );
  };

  const { ctx, currentZoom, cursorCoords, coverZoomRef } = useLeafletMap({
    pack,
    activeLayerId,
    containerRef,
    onCoordsClick: handleCoordsClick,
  });

  const geo = useMemo(
    () => ({ worldSizeMeters: pack.worldSizeMeters, tileSize: pack.tileSize }),
    [pack.worldSizeMeters, pack.tileSize],
  );

  useEffect(() => {
    if (ctx) renderGrid(ctx, geo, showGrid);
  }, [ctx, geo, showGrid]);

  useEffect(() => {
    if (ctx) renderLandmarks(ctx, geo, showLandmarks ? landmarks : [], currentZoom);
  }, [ctx, geo, landmarks, showLandmarks, currentZoom]);

  useEffect(() => {
    if (ctx) renderZones(ctx, geo, zones, t);
  }, [ctx, geo, zones, t]);

  useEffect(() => {
    if (ctx) renderOverlays(ctx, geo, overlays, { enabled: enabledOverlays, t });
  }, [ctx, geo, overlays, enabledOverlays, t]);

  useEffect(() => {
    if (ctx) renderLoot(ctx, geo, lootPoints, { mode: lootDisplayMode, t });
  }, [ctx, geo, lootPoints, lootDisplayMode, t]);

  useEffect(() => {
    if (ctx) renderEvents(ctx, geo, events, t);
  }, [ctx, geo, events, t]);

  useEffect(() => {
    if (ctx) {
      renderPlayers(ctx, geo, showPlayers ? players : [], {
        onSelect: id => onSelectPlayerRef.current?.(id),
        t,
      });
    }
  }, [ctx, geo, players, showPlayers, t]);

  useEffect(() => {
    if (ctx) renderMeasure(ctx, geo, measurePoints, t);
  }, [ctx, geo, measurePoints, t]);

  const map = ctx?.map;
  useEffect(() => {
    if (!map || !focusTarget) return;
    const pos = dayzToLatLng(focusTarget.x, focusTarget.z, pack.worldSizeMeters, pack.tileSize);
    map.flyTo(pos, Math.min(pack.maxZoom, Math.max(map.getZoom(), 3.5)), { duration: 0.6 });
  }, [map, focusTarget, pack.maxZoom, pack.worldSizeMeters, pack.tileSize]);

  const handleResetView = () => {
    map?.setView([-pack.tileSize / 2, pack.tileSize / 2], coverZoomRef.current, {
      animate: true,
    });
  };

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div
        className="relative overflow-hidden bg-[var(--color-canvas)]"
        style={{ height: `${heightPx}px` }}
      >
        {/* Important: Leaflet's unlayered CSS paints its container light grey. */}
        <div
          ref={containerRef}
          className="h-full w-full bg-[var(--color-canvas)]!"
          data-testid="dayz-map-canvas"
        />

        <MapControlsBar
          layers={pack.layers}
          activeLayerId={activeLayerId}
          onSelectLayer={setSelectedLayerId}
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid(v => !v)}
          hasLandmarks={landmarks.length > 0}
          showLandmarks={showLandmarks}
          onToggleLandmarks={() => setShowLandmarks(v => !v)}
          measuring={measuring}
          onToggleMeasure={() => {
            setMeasuring(v => {
              if (v) setMeasurePoints([]);
              return !v;
            });
          }}
          onResetView={handleResetView}
        />

        <MapCoordinateReadout coords={cursorCoords} copied={copiedCoords} />
      </div>

      {(overlays.length > 0 || players.length > 0) && (
        <MapFooterBar
          overlays={overlays}
          playerCount={players.length}
          showPlayers={showPlayers}
          onTogglePlayers={() => setShowPlayers(v => !v)}
          enabledOverlays={enabledOverlays}
          onToggleOverlay={id => setEnabledOverlays(prev => ({ ...prev, [id]: !prev[id] }))}
        />
      )}
    </div>
  );
}
