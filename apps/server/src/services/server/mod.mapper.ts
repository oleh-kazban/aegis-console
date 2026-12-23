import {
  type LaunchParamsPreviewDto,
  MOD_SOURCE_TYPE,
  type ModInstallStatus,
  type ModSyncStatus,
  type ServerModDto,
  serverModSchema,
  type ServerModsListResponseDto,
  serverModsListResponseSchema,
} from '@aegis/api-contracts';
import type { ServerMod } from '@aegis/database';
import { collectModLaunchFolders, formatModFlags } from '@aegis/dayz-config';

import { toIso, toIsoOrNull } from '../../utils/iso-date';

export interface ModDiskMetadata {
  installStatus?: ModInstallStatus;
  canDeleteWorkshopCache?: boolean;
}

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

export function toServerModDto(row: ServerMod, disk?: ModDiskMetadata): ServerModDto {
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
    remoteCheckedAt: toIsoOrNull(row.remoteCheckedAt),
    syncedWorkshopUpdatedAt: toIsoOrNull(row.syncedWorkshopUpdatedAt),
    lastSyncedAt: toIsoOrNull(row.lastSyncedAt),
    syncStatus: computeModSyncStatus(row),
    ...(disk?.installStatus !== undefined ? { installStatus: disk.installStatus } : {}),
    ...(disk?.canDeleteWorkshopCache !== undefined
      ? { canDeleteWorkshopCache: disk.canDeleteWorkshopCache }
      : {}),
    enabled: row.enabled,
    loadOrder: row.loadOrder,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  });
}

export function toModsListPayload(
  rows: ServerMod[],
  diskByModId?: ReadonlyMap<string, ModDiskMetadata>,
): ServerModsListResponseDto {
  const mods = rows.map(row => toServerModDto(row, diskByModId?.get(row.id)));
  const updateAvailableCount = mods.filter(m => m.syncStatus === 'update_available').length;
  return serverModsListResponseSchema.parse({
    mods,
    launchPreview: compileModLaunchParams(rows),
    updateAvailableCount,
  });
}
