// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { pack } from '../__fixtures__/world';
import { AuthTileLayer } from '../auth-tile-layer';
import { dayzToLatLng } from '../dayz-crs';
import { CanvasHeatmapLayer } from '../heatmap-layer';
import { worldApi } from '../world.queries';

import { useLeafletMap } from './useLeafletMap';

import '@aegis/module-api/web/testing';

let observers: {
  cb: () => void;
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}[];
let getTileBlob: MockInstance<typeof worldApi.getTileBlob>;
const realObserver = window.ResizeObserver;

beforeEach(() => {
  observers = [];
  class FakeObserver {
    observe = vi.fn();
    disconnect = vi.fn();
    constructor(cb: () => void) {
      observers.push({ cb, observe: this.observe, disconnect: this.disconnect });
    }
  }
  window.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
  getTileBlob = vi.spyOn(worldApi, 'getTileBlob').mockReturnValue(new Promise(() => undefined));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  window.ResizeObserver = realObserver;
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

function container(w = 1024, h = 512) {
  const div = document.createElement('div');
  Object.defineProperty(div, 'clientWidth', { value: w, configurable: true });
  Object.defineProperty(div, 'clientHeight', { value: h, configurable: true });
  document.body.appendChild(div);
  return div;
}

function setup(
  over: { pack?: ReturnType<typeof pack>; layerId?: string; size?: [number, number] } = {},
) {
  const div = container(...(over.size ?? [1024, 512]));
  const onCoordsClick = vi.fn();
  const containerRef = { current: div };
  const hook = renderHook(
    (props: { pack: ReturnType<typeof pack>; layerId: string }) =>
      useLeafletMap({
        pack: props.pack,
        activeLayerId: props.layerId,
        containerRef,
        onCoordsClick,
      }),
    { initialProps: { pack: over.pack ?? pack(), layerId: over.layerId ?? 'sat' } },
  );
  const map = () => {
    const m = hook.result.current.ctx?.map;
    if (!m) throw new Error('no map');
    return m;
  };
  return { ...hook, div, onCoordsClick, map };
}

const at = (x: number, z: number) => {
  const [lat, lng] = dayzToLatLng(x, z, 15360, 256);
  return { latlng: L.latLng(lat, lng) };
};

describe('useLeafletMap creation', () => {
  it('creates the map with every layer group and a heatmap layer', () => {
    const { result } = setup();
    const ctx = result.current.ctx;
    expect(ctx).not.toBeNull();
    expect(ctx?.heatmap).toBeInstanceOf(CanvasHeatmapLayer);
    for (const key of [
      'grid',
      'zones',
      'overlays',
      'lootPins',
      'landmarks',
      'events',
      'players',
      'measure',
    ] as const) {
      expect(ctx?.map.hasLayer(ctx[key])).toBe(true);
    }
  });

  it('computes the cover zoom, snapped up to a quarter step', () => {
    const { result, map } = setup({ size: [1100, 400] });
    // log2(1100 / 256) = 2.1 -> 2.25
    expect(result.current.coverZoomRef.current).toBe(2.25);
    expect(map().getMinZoom()).toBe(2.25);
  });

  it('clamps the cover zoom to the pack zoom range', () => {
    expect(
      setup({ size: [100000, 100000], pack: pack({ maxZoom: 3 }) }).result.current.coverZoomRef
        .current,
    ).toBe(3);
    expect(
      setup({ size: [10, 10], pack: pack({ minZoom: 1 }) }).result.current.coverZoomRef.current,
    ).toBe(1);
  });

  it('starts on the cover zoom', () => {
    const { map } = setup({ size: [1024, 512] });
    expect(map().getZoom()).toBe(2);
  });

  it('removes the map and stops observing on unmount', () => {
    const { unmount, map } = setup();
    const remove = vi.spyOn(map(), 'remove');
    unmount();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('builds a new map when the installed pack is replaced in place (same id, new zoom range)', () => {
    const { result, rerender, map } = setup();
    const first = map();
    rerender({ pack: pack({ maxZoom: 5 }), layerId: 'sat' });
    expect(result.current.ctx?.map).not.toBe(first);
  });

  it('works without ResizeObserver support', () => {
    // @ts-expect-error simulate an old browser
    delete window.ResizeObserver;
    const { result } = setup();
    expect(result.current.ctx).not.toBeNull();
  });
});

describe('useLeafletMap events', () => {
  it('reports rounded world coordinates on mouse move and clears them on mouse out', () => {
    const { result, map } = setup();
    act(() => void map().fire('mousemove', at(100.4, 2000.6)));
    expect(result.current.cursorCoords).toEqual({ x: 100, z: 2001 });
    act(() => void map().fire('mouseout'));
    expect(result.current.cursorCoords).toBeNull();
  });

  it.each([
    ['west of the world', -50, 100],
    ['east of the world', 16000, 100],
    ['south of the world', 100, -50],
    ['north of the world', 100, 16000],
  ])('treats a point %s as no coordinates', (_, x, z) => {
    const { result, map, onCoordsClick } = setup();
    act(() => void map().fire('mousemove', at(x, z)));
    expect(result.current.cursorCoords).toBeNull();
    act(() => void map().fire('click', at(x, z)));
    expect(onCoordsClick).not.toHaveBeenCalled();
  });

  it('forwards a click inside the world with rounded coordinates', () => {
    const { map, onCoordsClick } = setup();
    act(() => void map().fire('click', at(500.2, 600.7)));
    expect(onCoordsClick).toHaveBeenCalledWith({ x: 500, z: 601 });
  });

  it('accepts the world edges', () => {
    const { map, onCoordsClick } = setup();
    act(() => void map().fire('click', at(0, 15360)));
    expect(onCoordsClick).toHaveBeenCalledWith({ x: 0, z: 15360 });
  });

  it('tracks the zoom level on zoomend', () => {
    const { result, map } = setup();
    act(() => {
      map().setZoom(3, { animate: false });
      map().fire('zoomend');
    });
    expect(result.current.currentZoom).toBe(3);
  });

  it('recomputes the cover zoom when the container resizes', () => {
    const { result, div, map } = setup({ size: [1024, 512] });
    Object.defineProperty(div, 'clientWidth', { value: 2048 });
    act(() => observers[0].cb());
    expect(result.current.coverZoomRef.current).toBe(3);
    expect(map().getMinZoom()).toBe(3);
    expect(map().getZoom()).toBe(3);
    expect(result.current.currentZoom).toBe(3);
  });

  it('keeps the zoom when the container shrinks', () => {
    const { result, div, map } = setup({ size: [2048, 512] });
    act(() => void map().setZoom(4, { animate: false }));
    Object.defineProperty(div, 'clientWidth', { value: 1024 });
    act(() => observers[0].cb());
    expect(result.current.coverZoomRef.current).toBe(2);
    expect(map().getZoom()).toBe(4);
  });
});

describe('useLeafletMap tile layer', () => {
  const tileLayers = (map: L.Map) => {
    const found: AuthTileLayer[] = [];
    map.eachLayer(l => {
      if (l instanceof AuthTileLayer) found.push(l);
    });
    return found;
  };

  it('adds one authenticated tile layer for the active layer id', () => {
    const { map } = setup({ layerId: 'topo' });
    expect(tileLayers(map())).toHaveLength(1);
    expect(getTileBlob).toHaveBeenCalled();
    expect(getTileBlob.mock.calls[0].slice(0, 2)).toEqual(['alpha', 'topo']);
  });

  it('passes the pack revision, defaulting to 0', () => {
    setup({ pack: pack({ generatedAt: '2026-01-01' }) });
    expect(getTileBlob.mock.calls[0][3]).toMatchObject({ revision: '2026-01-01' });
    getTileBlob.mockClear();
    setup();
    expect(getTileBlob.mock.calls[0][3]).toMatchObject({ revision: '0' });
  });

  it('swaps the tile layer when the active layer id changes', () => {
    const { rerender, map } = setup({ layerId: 'sat' });
    const before = tileLayers(map())[0];
    rerender({ pack: pack(), layerId: 'topo' });
    const after = tileLayers(map());
    expect(after).toHaveLength(1);
    expect(after[0]).not.toBe(before);
  });
});
