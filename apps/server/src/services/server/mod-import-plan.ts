import {
  MOD_LOAD_TARGET,
  MOD_SOURCE_TYPE,
  type ModLoadTarget,
  type ModPresetDto,
  type ModPresetItemDto,
} from '@aegis/api-contracts';
import type { ServerMod } from '@aegis/database';

import type { PublishedFileMetadata } from '../steam/steam-workshop.service';

export function resolveUniqueBatchFolder(
  requestedFolder: string,
  workshopId: string,
  existingFoldersLower: Set<string>,
): string {
  const trimmed = requestedFolder.trim();
  if (!trimmed) {
    return '';
  }
  if (!existingFoldersLower.has(trimmed.toLowerCase())) {
    existingFoldersLower.add(trimmed.toLowerCase());
    return trimmed;
  }
  const disambiguated = `${trimmed.slice(0, 100)}_${workshopId}`;
  existingFoldersLower.add(disambiguated.toLowerCase());
  return disambiguated;
}

export interface PresetImportItem {
  workshopId: string;
  presetName: string;
  loadTarget: ModLoadTarget;
}

export interface HydratedImportItem {
  workshopId: string;
  name: string;
  suggestedFolder: string;
  loadTarget: ModLoadTarget;
  /** Steam metadata, or `undefined` when Steam was unreachable or the item is unlisted. */
  metadata: PublishedFileMetadata | undefined;
}

export function deduplicatePresetItems(preset: ModPresetDto): {
  presetItems: PresetImportItem[];
  duplicateCount: number;
} {
  const seenPresetWorkshopIds = new Set<string>();
  const presetItems: PresetImportItem[] = [];
  let duplicateCount = 0;

  const combinedPresetList: { item: ModPresetItemDto; loadTarget: ModLoadTarget }[] = [
    ...preset.steamWsMods.map(item => ({ item, loadTarget: MOD_LOAD_TARGET.CLIENT_SERVER })),
    ...preset.steamWsServerMods.map(item => ({ item, loadTarget: MOD_LOAD_TARGET.SERVER_ONLY })),
  ];

  for (const { item, loadTarget } of combinedPresetList) {
    if (seenPresetWorkshopIds.has(item.workshopId)) {
      duplicateCount += 1;
      continue;
    }
    seenPresetWorkshopIds.add(item.workshopId);
    presetItems.push({ workshopId: item.workshopId, presetName: item.name, loadTarget });
  }

  return { presetItems, duplicateCount };
}

export type ReplaceSlot =
  { kind: 'local'; row: ServerMod } | { kind: 'preset'; item: HydratedImportItem };

/**
 * Local mods keep their slots in the load order; the Workshop slots are refilled with the preset
 * in preset order, and any extra preset mods go after the last slot.
 */
export function planReplaceLoadOrder(
  existingMods: ServerMod[],
  hydratedItems: HydratedImportItem[],
): ReplaceSlot[] {
  const pending = [...hydratedItems];
  const slots: ReplaceSlot[] = [];

  for (const row of existingMods) {
    if (row.sourceType === MOD_SOURCE_TYPE.LOCAL) {
      slots.push({ kind: 'local', row });
      continue;
    }
    const next = pending.shift();
    if (next) {
      slots.push({ kind: 'preset', item: next });
    }
  }
  for (const item of pending) {
    slots.push({ kind: 'preset', item });
  }

  return slots;
}
