import { z } from 'zod';

import type { ModuleApiClient } from '@aegis/module-api/web';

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
} from '../contracts';

const MAPS = '/api/v1/modules/world/maps';
const serverPath = (serverId: string) =>
  `/api/v1/servers/${encodeURIComponent(serverId)}/modules/world`;

export function createWorldApi(client: ModuleApiClient) {
  return {
    list(): Promise<MapPackListResponseDto> {
      return client.get(MAPS, mapPackListResponseSchema);
    },

    importPack(file: Blob | ArrayBuffer | Uint8Array): Promise<MapPackImportResponseDto> {
      return client.postBinary(`${MAPS}/import`, mapPackImportResponseSchema, {
        body: file as BodyInit,
        contentType: 'application/zip',
        timeoutMs: 120_000,
      });
    },

    remove(mapId: string): Promise<void> {
      return client.delete(`${MAPS}/${encodeURIComponent(mapId)}`, z.void());
    },

    getLandmarks(mapId: string): Promise<MapLandmarksResponseDto> {
      return client.get(
        `${MAPS}/${encodeURIComponent(mapId)}/landmarks`,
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
        `${MAPS}/${encodeURIComponent(mapId)}/tiles/${encodeURIComponent(layer)}/${encodeURIComponent(String(zCoord))}/${encodeURIComponent(xy)}${query}`,
        { signal },
      );
    },

    getServerTactical(serverId: string): Promise<ServerTacticalMapResponseDto> {
      return client.get(`${serverPath(serverId)}/tactical`, serverTacticalMapResponseSchema);
    },

    getServerLoot(serverId: string): Promise<ServerLootMapResponseDto> {
      return client.get(`${serverPath(serverId)}/loot`, serverLootMapResponseSchema);
    },
  };
}

export type WorldApi = ReturnType<typeof createWorldApi>;
