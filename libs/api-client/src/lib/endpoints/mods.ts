import { z } from 'zod';

import {
  type AddServerModDto,
  type BatchAddServerModsDto,
  type BatchAddServerModsResponseDto,
  batchAddServerModsResponseSchema,
  type BatchDownloadModsDto,
  type ExportServerModsQueryDto,
  type ImportServerModsDto,
  type ImportServerModsResponseDto,
  importServerModsResponseSchema,
  type ModPresetDto,
  modPresetSchema,
  type ReorderServerModsDto,
  type ReplaceRealFoldersDto,
  type ReplaceRealFoldersResponseDto,
  replaceRealFoldersResponseSchema,
  type ServerModDto,
  serverModSchema,
  type ServerModsListResponseDto,
  serverModsListResponseSchema,
  type TaskAcceptedResponseDto,
  taskAcceptedResponseSchema,
  type UpdateServerModDto,
  type VerifyServerModsDto,
  type WorkshopLookupRequestDto,
  type WorkshopLookupResponseDto,
  workshopLookupResponseSchema,
  type WorkshopSearchQueryDto,
  type WorkshopSearchResponseDto,
  workshopSearchResponseSchema,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

// Workshop calls reach Steam and can take longer than the default limit.
export const WORKSHOP_TIMEOUT_MS = 60_000;

const deleteModResponseSchema = z.object({ success: z.boolean() });

export function createModsEndpoint(client: HttpClient) {
  return {
    list: (serverId: string): Promise<ServerModsListResponseDto> =>
      client.get(`/api/v1/servers/${serverId}/mods`, serverModsListResponseSchema),

    add: (serverId: string, dto: AddServerModDto): Promise<ServerModDto> =>
      client.post(`/api/v1/servers/${serverId}/mods`, serverModSchema, dto),

    batchAdd: (
      serverId: string,
      dto: BatchAddServerModsDto,
    ): Promise<BatchAddServerModsResponseDto> =>
      client.post(`/api/v1/servers/${serverId}/mods/batch`, batchAddServerModsResponseSchema, dto, {
        timeoutMs: WORKSHOP_TIMEOUT_MS,
      }),

    update: (serverId: string, modId: string, dto: UpdateServerModDto): Promise<ServerModDto> =>
      client.patch(`/api/v1/servers/${serverId}/mods/${modId}`, serverModSchema, dto),

    delete: (
      serverId: string,
      modId: string,
      options?: { deleteCache?: boolean },
    ): Promise<{ success: boolean }> => {
      const qs = options?.deleteCache ? '?deleteCache=true' : '';
      return client.delete(
        `/api/v1/servers/${serverId}/mods/${modId}${qs}`,
        deleteModResponseSchema,
      );
    },

    reorder: (serverId: string, dto: ReorderServerModsDto): Promise<ServerModsListResponseDto> =>
      client.put(`/api/v1/servers/${serverId}/mods/reorder`, serverModsListResponseSchema, dto),

    checkUpdates: (serverId: string): Promise<ServerModsListResponseDto> =>
      client.post(
        `/api/v1/servers/${serverId}/mods/check-updates`,
        serverModsListResponseSchema,
        undefined,
        { timeoutMs: WORKSHOP_TIMEOUT_MS },
      ),

    download: (serverId: string, modId: string): Promise<TaskAcceptedResponseDto> =>
      client.post(`/api/v1/servers/${serverId}/mods/${modId}/download`, taskAcceptedResponseSchema),

    downloadBatch: (
      serverId: string,
      dto?: BatchDownloadModsDto,
    ): Promise<TaskAcceptedResponseDto> =>
      client.post(
        `/api/v1/servers/${serverId}/mods/download-batch`,
        taskAcceptedResponseSchema,
        dto ?? {},
      ),

    verify: (serverId: string, dto?: VerifyServerModsDto): Promise<TaskAcceptedResponseDto> =>
      client.post(`/api/v1/servers/${serverId}/mods/verify`, taskAcceptedResponseSchema, dto ?? {}),

    replaceRealFolders: (
      serverId: string,
      dto: ReplaceRealFoldersDto,
    ): Promise<ReplaceRealFoldersResponseDto> =>
      client.post(
        `/api/v1/servers/${serverId}/mods/replace-real-folders`,
        replaceRealFoldersResponseSchema,
        dto,
      ),

    importPreset: (
      serverId: string,
      dto: ImportServerModsDto,
    ): Promise<ImportServerModsResponseDto> =>
      client.post(`/api/v1/servers/${serverId}/mods/import`, importServerModsResponseSchema, dto, {
        timeoutMs: WORKSHOP_TIMEOUT_MS,
      }),

    exportPreset: (serverId: string, query?: ExportServerModsQueryDto): Promise<ModPresetDto> => {
      const params = new URLSearchParams();
      if (query?.includeDisabled !== undefined) {
        params.set('includeDisabled', String(query.includeDisabled));
      }
      const qs = params.toString();
      return client.get(
        qs
          ? `/api/v1/servers/${serverId}/mods/export-preset?${qs}`
          : `/api/v1/servers/${serverId}/mods/export-preset`,
        modPresetSchema,
      );
    },

    lookupWorkshop: (dto: WorkshopLookupRequestDto): Promise<WorkshopLookupResponseDto> =>
      client.post('/api/v1/workshop/lookup', workshopLookupResponseSchema, dto, {
        timeoutMs: WORKSHOP_TIMEOUT_MS,
      }),

    searchWorkshop: (query: WorkshopSearchQueryDto): Promise<WorkshopSearchResponseDto> => {
      const params = new URLSearchParams();
      if (query.q !== undefined) params.set('q', query.q);
      if (query.page !== undefined) params.set('page', String(query.page));
      if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
      const qs = params.toString();
      return client.get(
        qs ? `/api/v1/workshop/search?${qs}` : '/api/v1/workshop/search',
        workshopSearchResponseSchema,
      );
    },
  };
}
