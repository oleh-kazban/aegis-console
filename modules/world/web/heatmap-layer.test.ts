// @vitest-environment jsdom
import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CanvasHeatmapLayer } from './heatmap-layer';

import '@aegis/module-api/web/testing';

const PALETTE_BYTES = 256 * 4;

function fakeContext(imageAlpha: number[] = []) {
  const data = new Uint8ClampedArray(PALETTE_BYTES);
  for (const [i, a] of imageAlpha.entries()) data[i * 4 + 3] = a;
  const gradient = { addColorStop: vi.fn() };
  return {
    clearRect: vi.fn(),
    createRadialGradient: vi.fn(() => gradient),
    createLinearGradient: vi.fn(() => gradient),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    putImageData: vi.fn(),
    getImageData: vi.fn(() => ({ data })),
    fillStyle: '',
    data,
  };
}

let ctx2d: ReturnType<typeof fakeContext> | null;

beforeEach(() => {
  ctx2d = fakeContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => ctx2d) as unknown as HTMLCanvasElement['getContext'],
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

function mountMap(size = { w: 400, h: 300 }) {
  const div = document.createElement('div');
  Object.defineProperty(div, 'clientWidth', { value: size.w });
  Object.defineProperty(div, 'clientHeight', { value: size.h });
  document.body.appendChild(div);
  const map = L.map(div, { crs: L.CRS.Simple, zoomAnimation: false });
  map.setView([-100, 100], 0);
  return map;
}

describe('CanvasHeatmapLayer lifecycle', () => {
  it('adds one canvas to the overlay pane and removes it on remove', () => {
    const map = mountMap();
    const layer = new CanvasHeatmapLayer().addTo(map);
    const pane = map.getPanes().overlayPane;
    expect(pane.querySelectorAll('canvas')).toHaveLength(1);
    expect(pane.querySelector('canvas')?.style.zIndex).toBe('250');
    map.removeLayer(layer);
    expect(pane.querySelectorAll('canvas')).toHaveLength(0);
  });

  it.each(['zoomend', 'moveend', 'resize'])('redraws on %s', event => {
    const map = mountMap();
    const layer = new CanvasHeatmapLayer([{ lat: -100, lng: 100, weight: 1 }]);
    layer.addTo(map);
    ctx2d?.clearRect.mockClear();
    map.fire(event);
    expect(ctx2d?.clearRect).toHaveBeenCalledTimes(1);
  });

  it('stops redrawing after removal', () => {
    const map = mountMap();
    const layer = new CanvasHeatmapLayer().addTo(map);
    map.removeLayer(layer);
    ctx2d?.clearRect.mockClear();
    map.fire('moveend');
    map.fire('zoomend');
    map.fire('resize');
    expect(ctx2d?.clearRect).not.toHaveBeenCalled();
  });
});

describe('CanvasHeatmapLayer drawing', () => {
  it('clears the canvas to the map size and draws nothing for no points', () => {
    const map = mountMap({ w: 400, h: 300 });
    new CanvasHeatmapLayer().addTo(map);
    expect(ctx2d?.clearRect).toHaveBeenCalledWith(0, 0, 400, 300);
    expect(ctx2d?.createRadialGradient).not.toHaveBeenCalled();
  });

  it('skips drawing when the map has no size', () => {
    const map = mountMap({ w: 0, h: 0 });
    new CanvasHeatmapLayer([{ lat: -100, lng: 100, weight: 1 }]).addTo(map);
    expect(ctx2d?.clearRect).not.toHaveBeenCalled();
  });

  it('draws a gradient for each visible point and skips points far outside the view', () => {
    const map = mountMap();
    new CanvasHeatmapLayer([
      { lat: -100, lng: 100, weight: 5 },
      { lat: -100, lng: 5000, weight: 5 },
    ]).addTo(map);
    expect(ctx2d?.createRadialGradient).toHaveBeenCalledTimes(1);
    expect(ctx2d?.putImageData).toHaveBeenCalledTimes(1);
  });

  it('redraws when points are set', () => {
    const map = mountMap();
    const layer = new CanvasHeatmapLayer().addTo(map);
    layer.setPoints([{ lat: -100, lng: 100, weight: 1 }]);
    expect(ctx2d?.createRadialGradient).toHaveBeenCalledTimes(1);
    layer.setPoints([]);
    expect(ctx2d?.createRadialGradient).toHaveBeenCalledTimes(1);
  });

  it('colorizes only painted pixels and caps their alpha at 205', () => {
    const map = mountMap();
    ctx2d = fakeContext([0, 100, 255]);
    new CanvasHeatmapLayer([{ lat: -100, lng: 100, weight: 1 }]).addTo(map);
    const data = ctx2d.data;
    expect(data[3]).toBe(0);
    expect(data[7]).toBe(85);
    expect(data[11]).toBe(205);
  });

  it('does not throw when the canvas has no 2d context', () => {
    ctx2d = null;
    const map = mountMap();
    expect(() =>
      new CanvasHeatmapLayer([{ lat: -100, lng: 100, weight: 1 }]).addTo(map),
    ).not.toThrow();
  });

  it('does not redraw before it is added to a map', () => {
    const layer = new CanvasHeatmapLayer();
    layer.setPoints([{ lat: 0, lng: 0, weight: 1 }]);
    expect(ctx2d?.clearRect).not.toHaveBeenCalled();
  });
});
