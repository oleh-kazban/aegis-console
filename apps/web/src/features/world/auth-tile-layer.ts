import L from 'leaflet';

import { apiClient } from '@aegis/api-client';

const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export interface AuthTileLayerOptions extends L.TileLayerOptions {
  mapId: string;
  layerId: string;
  revision?: string;
}

/**
 * Leaflet TileLayer that fetches WebP tiles through `apiClient.maps.getTileBlob`
 * (keeping Bearer tokens out of URLs per DSM-00348) and deterministically revokes
 * ObjectURLs on tile unload and layer removal.
 */
export class AuthTileLayer extends L.TileLayer {
  private readonly mapId: string;
  private readonly layerId: string;
  private readonly revision?: string;
  private readonly objectUrls = new Map<HTMLImageElement, string>();
  private readonly unloadedTiles = new WeakSet<HTMLImageElement>();
  private readonly controllers = new Map<HTMLImageElement, AbortController>();
  private disposed = false;

  constructor(options: AuthTileLayerOptions) {
    super('', options);
    this.mapId = options.mapId;
    this.layerId = options.layerId;
    this.revision = options.revision;

    this.on('tileunload', (event: L.TileEvent) => {
      const img = event.tile as HTMLImageElement;
      this.unloadedTiles.add(img);
      this.controllers.get(img)?.abort();
      this.controllers.delete(img);
      const existing = this.objectUrls.get(img);
      if (existing) {
        URL.revokeObjectURL(existing);
        this.objectUrls.delete(img);
      }
    });
  }

  override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('img');
    tile.alt = '';
    tile.setAttribute('role', 'presentation');

    const gridLimit = 1 << coords.z;
    if (
      coords.z < 0 ||
      coords.x < 0 ||
      coords.y < 0 ||
      coords.x >= gridLimit ||
      coords.y >= gridLimit
    ) {
      tile.src = TRANSPARENT_PIXEL;
      done(undefined, tile);
      return tile;
    }

    const controller = new AbortController();
    this.controllers.set(tile, controller);

    const fetchTile = (attempt: number) => {
      apiClient.maps
        .getTileBlob(this.mapId, this.layerId, coords.z, {
          x: coords.x,
          y: coords.y,
          revision: this.revision,
          signal: controller.signal,
        })
        .then(({ blob }) => {
          // Tile left the viewport before the fetch resolved: do not create a URL nobody revokes.
          if (this.disposed || this.unloadedTiles.has(tile)) return;
          const url = URL.createObjectURL(blob);
          this.objectUrls.set(tile, url);
          tile.onload = () => done(undefined, tile);
          tile.onerror = () => done(new Error(), tile);
          tile.src = url;
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          if (this.disposed || this.unloadedTiles.has(tile)) return;
          // Retry once on transient connection drops (e.g. backend tsx watch restart)
          if (attempt === 0) {
            window.setTimeout(() => {
              if (!this.disposed && !this.unloadedTiles.has(tile)) fetchTile(1);
            }, 450);
            return;
          }
          tile.src = TRANSPARENT_PIXEL;
          done(err instanceof Error ? err : new Error(), tile);
        });
    };

    fetchTile(0);

    return tile;
  }

  override onRemove(map: L.Map): this {
    this.disposed = true;
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
    for (const url of this.objectUrls.values()) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls.clear();
    return super.onRemove(map);
  }
}
