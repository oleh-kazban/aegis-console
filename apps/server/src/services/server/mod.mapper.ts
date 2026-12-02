import {
  type LaunchParamsPreviewDto,
  MOD_SOURCE_TYPE,
  type ModSyncStatus,
  type ServerModDto,
  serverModSchema,
  type ServerModsListResponseDto,
  serverModsListResponseSchema,
} from '@aegis/api-contracts';
import type { ServerMod } from '@aegis/database';
import { collectModLaunchFolders, formatModFlags } from '@aegis/dayz-config';

import { toIso, toIsoOrNull } from '../../utils/iso-date';

export function computeModSyncStatus(
  mod: Pick<ServerMod, 'sourceType' | 'remoteUpdatedAt' | 'syncedWorkshopUpdatedAt'>,
): ModSyncStatus {
  if (mod.sourceType === MOD_SOURCE_TYPE.LOCAL) {
    return 'local';
  }
  if (!mod.syncedWorkshopUpdatedAt) {
    return 'not_synced';
  }
  if (
    mod.remoteUpdatedAt &&
    mod.remoteUpdatedAt.getTime() > mod.syncedWorkshopUpdatedAt.getTime()
  ) {
    return 'update_available';
  }
  return 'up_to_date';
}

export function compileModLaunchParams(
  mods: readonly Pick<ServerMod, 'enabled' | 'loadTarget' | 'folderName' | 'loadOrder'>[],
): LaunchParamsPreviewDto {
  const context = collectModLaunchFolders(mods);
  const { modFlag, serverModFlag } = formatModFlags(context);

  return {
    modFlag,
    serverModFlag,
    combinedArgs: [modFlag, serverModFlag].filter(Boolean),
    missingFolderCount: context.missingFolderCount,
  };
}

export function toServerModDto(row: ServerMod): ServerModDto {
  return serverModSchema.parse({
    id: row.id,
    serverId: row.serverId,
    sourceType: row.sourceType,
    loadTarget: row.loadTarget,
    workshopId: row.workshopId,
    workshopUrl: row.workshopId
      ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${row.workshopId}`
      : null,
    folderName: row.folderName,
    name: row.name,
    sizeBytes: row.sizeBytes,
    remoteUpdatedAt: toIsoOrNull(row.remoteUpdatedAt),
    syncedWorkshopUpdatedAt: toIsoOrNull(row.syncedWorkshopUpdatedAt),
    lastSyncedAt: toIsoOrNull(row.lastSyncedAt),
    syncStatus: computeModSyncStatus(row),
    enabled: row.enabled,
    loadOrder: row.loadOrder,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  });
}

export function toModsListPayload(rows: ServerMod[]): ServerModsListResponseDto {
  const mods = rows.map(toServerModDto);
  const updateAvailableCount = mods.filter(m => m.syncStatus === 'update_available').length;
  return serverModsListResponseSchema.parse({
    mods,
    launchPreview: compileModLaunchParams(rows),
    updateAvailableCount,
  });
}
