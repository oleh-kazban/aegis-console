import L from 'leaflet';

export interface HeatPoint {
  lat: number;
  lng: number;
  weight: number;
}

/**
 * Lightweight, zero-dependency Leaflet Canvas heatmap layer.
 * Renders smooth radial density gradients (cyan -> emerald -> amber -> crimson)
 * on pan/zoom without allocating DOM nodes.
 */
export class CanvasHeatmapLayer extends L.Layer {
  private canvas: HTMLCanvasElement | null = null;
  private points: HeatPoint[] = [];
  private palette: Uint8ClampedArray;

  constructor(points: HeatPoint[] = []) {
    super();
    this.points = points;
    this.palette = buildColorPalette();
  }

  setPoints(points: HeatPoint[]): void {
    this.points = points;
    this.redraw();
  }

  override onAdd(map: L.Map): this {
    const canvas = L.DomUtil.create('canvas', 'pointer-events-none leaflet-zoom-hide');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.zIndex = '250';
    this.canvas = canvas;

    map.getPanes().overlayPane.appendChild(canvas);
    map.on('moveend zoomend resize', this.redraw, this);
    this.redraw();
    return this;
  }

  override onRemove(map: L.Map): this {
    map.off('moveend zoomend resize', this.redraw, this);
    if (this.canvas) {
      L.DomUtil.remove(this.canvas);
      this.canvas = null;
    }
    return this;
  }

  redraw = (): void => {
    const map = this._map;
    const canvas = this.canvas;
    if (!map || !canvas) return;

    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, topLeft);
    canvas.width = size.x;
    canvas.height = size.y;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, size.x, size.y);
    if (this.points.length === 0) return;

    const zoom = map.getZoom();
    const radius = Math.max(12, Math.min(34, 14 + zoom * 3));
    const maxWeight = this.points.reduce((acc, p) => Math.max(acc, p.weight), 1);

    // Draw grayscale alpha accumulation
    for (const pt of this.points) {
      const p = map.latLngToContainerPoint([pt.lat, pt.lng]);
      if (p.x < -radius || p.y < -radius || p.x > size.x + radius || p.y > size.y + radius) {
        continue;
      }
      const alpha = Math.max(0.08, Math.min(0.45, (pt.weight / maxWeight) * 0.35 + 0.08));
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
      grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Colorize alpha channel using precomputed 256-entry gradient LUT
    const img = ctx.getImageData(0, 0, size.x, size.y);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha === 0) continue;
      const offset = alpha * 4;
      data[i] = this.palette[offset];
      data[i + 1] = this.palette[offset + 1];
      data[i + 2] = this.palette[offset + 2];
      data[i + 3] = Math.min(205, Math.round(alpha * 0.85));
    }
    ctx.putImageData(img, 0, 0);
  };
}

function buildColorPalette(): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Uint8ClampedArray(256 * 4);
  // Data colors are hex: canvas and SVG layers cannot use CSS variables.
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, 'rgba(56, 189, 248, 0)');
  grad.addColorStop(0.25, '#38bdf8');
  grad.addColorStop(0.5, '#22c55e');
  grad.addColorStop(0.75, '#f59e0b');
  grad.addColorStop(1.0, '#ef4444');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}
