// @vitest-environment jsdom
import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { AuthTileLayer } from './auth-tile-layer';
import { worldApi } from './world.queries';

import '@aegis/module-api/web/testing';

type TileResult = { blob: Blob; contentDisposition: string | null };

const coords = (x: number, y: number, z: number) => ({ x, y, z }) as L.Coords;
const tileResult = (): TileResult => ({ blob: new Blob(['x']), contentDisposition: null });

function mount() {
  const div = document.createElement('div');
  document.body.appendChild(div);
  const map = L.map(div, { crs: L.CRS.Simple, zoomAnimation: false });
  map.setView([0, 0], 0);
  const layer = new AuthTileLayer({ mapId: 'alpha', layerId: 'sat', revision: 'r1' });
  // The map loads its own visible tiles on add; park them, then forget those calls.
  const fallback = getTileBlob.getMockImplementation();
  getTileBlob.mockImplementation(() => new Promise(() => undefined));
  layer.addTo(map);
  getTileBlob.mockClear();
  if (fallback) getTileBlob.mockImplementation(fallback);
  return { map, layer, div };
}

let getTileBlob: MockInstance<typeof worldApi.getTileBlob>;
let create: ReturnType<typeof vi.fn>;
let revoke: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  getTileBlob = vi
    .spyOn(worldApi, 'getTileBlob')
    .mockImplementation(() => Promise.resolve(tileResult()));
  create = vi.fn(() => 'blob:tile-1');
  revoke = vi.fn();
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('AuthTileLayer tile loading', () => {
  it('requests the tile through the api client with an abort signal in the options object', () => {
    const { layer } = mount();
    layer.createTile(coords(1, 0, 1), vi.fn());
    expect(getTileBlob).toHaveBeenCalledTimes(1);
    const [mapId, layerId, z, opts] = getTileBlob.mock.calls[0];
    expect([mapId, layerId, z]).toEqual(['alpha', 'sat', 1]);
    expect(opts).toEqual({ x: 1, y: 0, revision: 'r1', signal: expect.any(AbortSignal) });
  });

  it('puts the blob URL on the tile and reports done when the image loads', async () => {
    const { layer } = mount();
    const done = vi.fn();
    const tile = layer.createTile(coords(0, 0, 0), done) as HTMLImageElement;
    await vi.advanceTimersByTimeAsync(0);
    expect(tile.getAttribute('src')).toBe('blob:tile-1');
    tile.onload?.(new Event('load'));
    expect(done).toHaveBeenCalledWith(undefined, tile);
  });

  it('reports an error to done when the image fails to decode', async () => {
    const { layer } = mount();
    const done = vi.fn();
    const tile = layer.createTile(coords(0, 0, 0), done) as HTMLImageElement;
    await vi.advanceTimersByTimeAsync(0);
    tile.onerror?.(new Event('error'));
    expect(done).toHaveBeenCalledWith(expect.any(Error), tile);
  });

  it.each([
    ['negative x', coords(-1, 0, 1)],
    ['negative y', coords(0, -1, 1)],
    ['x beyond the grid', coords(2, 0, 1)],
    ['y beyond the grid', coords(0, 2, 1)],
    ['negative zoom', coords(0, 0, -1)],
  ])('serves a transparent pixel without a request for %s', (_, c) => {
    const { layer } = mount();
    const done = vi.fn();
    const tile = layer.createTile(c, done) as HTMLImageElement;
    expect(getTileBlob).not.toHaveBeenCalled();
    expect(tile.getAttribute('src')).toMatch(/^data:image\/gif/);
    expect(done).toHaveBeenCalledWith(undefined, tile);
  });

  it('marks tiles as decorative images', () => {
    const { layer } = mount();
    const tile = layer.createTile(coords(0, 0, 0), vi.fn());
    expect(tile.getAttribute('alt')).toBe('');
    expect(tile.getAttribute('role')).toBe('presentation');
  });
});

describe('AuthTileLayer cancellation and cleanup', () => {
  const signalOf = () => getTileBlob.mock.calls[0][3] as { signal: AbortSignal };

  it('aborts the fetch and revokes nothing extra when a tile unloads before it resolves', async () => {
    const { layer } = mount();
    const tile = layer.createTile(coords(0, 0, 0), vi.fn());
    layer.fire('tileunload', { tile });
    expect(signalOf().signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(create).not.toHaveBeenCalled();
  });

  it('revokes the blob URL when a loaded tile unloads', async () => {
    const { layer } = mount();
    const tile = layer.createTile(coords(0, 0, 0), vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    layer.fire('tileunload', { tile });
    expect(revoke).toHaveBeenCalledWith('blob:tile-1');
  });

  it('aborts in-flight fetches and revokes URLs on layer removal', async () => {
    const { layer, map } = mount();
    layer.createTile(coords(0, 0, 0), vi.fn());
    const inflight = signalOf().signal;
    getTileBlob.mockReturnValue(new Promise(() => undefined));
    layer.createTile(coords(1, 0, 1), vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    map.removeLayer(layer);
    expect(inflight.aborted).toBe(true);
    expect(getTileBlob.mock.calls[1][3]).toEqual(
      expect.objectContaining({ signal: expect.objectContaining({ aborted: true }) }),
    );
    expect(revoke).toHaveBeenCalledWith('blob:tile-1');
  });

  it('does not create a blob URL when the layer is removed before the fetch resolves', async () => {
    const { layer, map } = mount();
    layer.createTile(coords(0, 0, 0), vi.fn());
    map.removeLayer(layer);
    await vi.advanceTimersByTimeAsync(1000);
    expect(create).not.toHaveBeenCalled();
  });

  it('ignores an AbortError: no retry and no done call', async () => {
    getTileBlob.mockRejectedValue(new DOMException('aborted', 'AbortError'));
    const { layer } = mount();
    const done = vi.fn();
    const tile = layer.createTile(coords(0, 0, 0), done);
    layer.fire('tileunload', { tile });
    await vi.advanceTimersByTimeAsync(2000);
    expect(getTileBlob).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('AuthTileLayer failure and retry', () => {
  it('retries once after 450 ms on a transient failure', async () => {
    const { layer } = mount();
    getTileBlob.mockRejectedValueOnce(new Error('network'));
    const done = vi.fn();
    const tile = layer.createTile(coords(0, 0, 0), done) as HTMLImageElement;
    await vi.advanceTimersByTimeAsync(449);
    expect(getTileBlob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(getTileBlob).toHaveBeenCalledTimes(2);
    expect(tile.getAttribute('src')).toBe('blob:tile-1');
    expect(done).not.toHaveBeenCalled();
  });

  it('gives up after one retry, shows a transparent pixel and reports the error', async () => {
    const failure = new Error('still down');
    getTileBlob.mockRejectedValue(failure);
    const { layer } = mount();
    const done = vi.fn();
    const tile = layer.createTile(coords(0, 0, 0), done) as HTMLImageElement;
    await vi.advanceTimersByTimeAsync(450);
    await vi.advanceTimersByTimeAsync(1000);
    expect(getTileBlob).toHaveBeenCalledTimes(2);
    expect(tile.getAttribute('src')).toMatch(/^data:image\/gif/);
    expect(done).toHaveBeenCalledWith(failure, tile);
  });

  it('wraps a non-Error rejection in an Error', async () => {
    getTileBlob.mockRejectedValue('boom');
    const { layer } = mount();
    const done = vi.fn();
    layer.createTile(coords(0, 0, 0), done);
    await vi.advanceTimersByTimeAsync(2000);
    expect(done).toHaveBeenCalledWith(expect.any(Error), expect.anything());
  });

  it('skips the retry when the tile unloaded during the wait', async () => {
    getTileBlob.mockRejectedValue(new Error('network'));
    const { layer } = mount();
    const tile = layer.createTile(coords(0, 0, 0), vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    layer.fire('tileunload', { tile });
    await vi.advanceTimersByTimeAsync(1000);
    expect(getTileBlob).toHaveBeenCalledTimes(1);
  });

  it('skips the retry when the layer was removed during the wait', async () => {
    getTileBlob.mockRejectedValue(new Error('network'));
    const { layer, map } = mount();
    layer.createTile(coords(0, 0, 0), vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    map.removeLayer(layer);
    await vi.advanceTimersByTimeAsync(1000);
    expect(getTileBlob).toHaveBeenCalledTimes(1);
  });
});
