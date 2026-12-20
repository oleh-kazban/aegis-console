import { z } from 'zod';

import {
  type MapLandmarksResponseDto,
  mapLandmarksResponseSchema,
  type MapPackImportResponseDto,
  mapPackImportResponseSchema,
  type MapPackListResponseDto,
  mapPackListResponseSchema,
  type ServerLootMapResponseDto,
  serverLootMapResponseSchema,
  type ServerTacticalMapResponseDto,
  serverTacticalMapResponseSchema,
} from '@aegis/api-contracts';

import type { HttpClient } from '../http-client';

export function createMapsEndpoint(client: HttpClient) {
  return {
    list(): Promise<MapPackListResponseDto> {
      return client.get('/api/v1/maps', mapPackListResponseSchema);
    },

    importPack(file: Blob | ArrayBuffer | Uint8Array): Promise<MapPackImportResponseDto> {
      return client.postBinary('/api/v1/maps/import', mapPackImportResponseSchema, {
        body: file as BodyInit,
        contentType: 'application/zip',
        timeoutMs: 120_000,
      });
    },

    remove(mapId: string): Promise<void> {
      return client.delete(`/api/v1/maps/${encodeURIComponent(mapId)}`, z.void());
    },

    getLandmarks(mapId: string): Promise<MapLandmarksResponseDto> {
      return client.get(
        `/api/v1/maps/${encodeURIComponent(mapId)}/landmarks`,
        mapLandmarksResponseSchema,
      );
    },

    getTileBlob(
      mapId: string,
      layer: string,
      zCoord: number | string,
      tile: string | { x: number; y: number; revision?: string; signal?: AbortSignal },
    ): Promise<{ blob: Blob; contentDisposition: string | null }> {
      const xy = typeof tile === 'string' ? tile : `${tile.x}_${tile.y}`;
      const rev = typeof tile === 'string' ? undefined : tile.revision;
      const signal = typeof tile === 'string' ? undefined : tile.signal;
      const query = rev ? `?v=${encodeURIComponent(rev)}` : '';
      return client.getBlob(
        `/api/v1/maps/${encodeURIComponent(mapId)}/tiles/${encodeURIComponent(layer)}/${encodeURIComponent(String(zCoord))}/${encodeURIComponent(xy)}${query}`,
        { signal },
      );
    },

    getServerTactical(serverId: string): Promise<ServerTacticalMapResponseDto> {
      return client.get(
        `/api/v1/servers/${encodeURIComponent(serverId)}/world/tactical`,
        serverTacticalMapResponseSchema,
      );
    },

    getServerLoot(serverId: string): Promise<ServerLootMapResponseDto> {
      return client.get(
        `/api/v1/servers/${encodeURIComponent(serverId)}/world/loot`,
        serverLootMapResponseSchema,
      );
    },
  };
}

export type MapsEndpoint = ReturnType<typeof createMapsEndpoint>;
