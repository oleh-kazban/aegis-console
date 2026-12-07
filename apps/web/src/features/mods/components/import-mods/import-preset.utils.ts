import {
  type ImportServerModsResponseDto,
  MOD_IMPORT_MODE,
  type ModImportMode,
  type ModLoadTarget,
  type ModPresetDto,
  modPresetSchema,
  type ServerModDto,
} from '@aegis/api-contracts';
import { enUSTranslations, i18n, notifySuccess } from '@aegis/web/core';

/** The English text of the file read error; the hook shows it in the current language. */
export const FILE_READ_ERROR = enUSTranslations.mods.import.fileReadError;

export interface PresetEntry {
  workshopId: string;
  name: string;
  loadTarget: ModLoadTarget;
}

export interface DiffItem {
  workshopId: string;
  name: string;
  loadTarget: ModLoadTarget;
  status: 'new' | 'installed' | 'removed';
}

export interface PresetDiff {
  diffItems: DiffItem[];
  newCount: number;
  installedCount: number;
  removedCount: number;
  duplicateCount: number;
}

export const EMPTY_DIFF: PresetDiff = {
  diffItems: [],
  newCount: 0,
  installedCount: 0,
  removedCount: 0,
  duplicateCount: 0,
};

export function parseAndValidatePreset(rawText: string): {
  preset: ModPresetDto | null;
  error: string | null;
} {
  if (!rawText.trim()) {
    return { preset: null, error: null };
  }
  try {
    const json = JSON.parse(rawText);
    const parsed = modPresetSchema.safeParse(json);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const path = firstIssue.path.length > 0 ? `${firstIssue.path.join('.')}: ` : '';
      return { preset: null, error: `${path}${firstIssue.message}` };
    }
    const totalCount = parsed.data.steamWsMods.length + parsed.data.steamWsServerMods.length;
    if (totalCount === 0) {
      return {
        preset: null,
        error: i18n.t('mods.import.emptyPreset'),
      };
    }
    return { preset: parsed.data, error: null };
  } catch (err) {
    return {
      preset: null,
      error:
        err instanceof Error
          ? i18n.t('mods.import.invalidJsonDetail', { message: err.message })
          : i18n.t('mods.import.invalidJson'),
    };
  }
}

/**
 * Flattens the preset the same way the server does: client mods first, then server-only mods,
 * keeping only the first occurrence of each Workshop ID.
 */
export function dedupePresetEntries(preset: ModPresetDto): {
  entries: PresetEntry[];
  duplicateCount: number;
} {
  const seen = new Set<string>();
  const entries: PresetEntry[] = [];
  let duplicateCount = 0;

  const combined: PresetEntry[] = [
    ...preset.steamWsMods.map(item => ({ ...item, loadTarget: 'client_server' as const })),
    ...preset.steamWsServerMods.map(item => ({ ...item, loadTarget: 'server_only' as const })),
  ];
  for (const entry of combined) {
    if (seen.has(entry.workshopId)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(entry.workshopId);
    entries.push(entry);
  }

  return { entries, duplicateCount };
}

export function getPresetWorkshopIds(preset: ModPresetDto): Set<string> {
  return new Set(dedupePresetEntries(preset).entries.map(entry => entry.workshopId));
}

export function findRemovedMods(installedMods: ServerModDto[], presetIds: Set<string>): DiffItem[] {
  return installedMods.flatMap(mod =>
    mod.sourceType === 'workshop' && mod.workshopId && !presetIds.has(mod.workshopId)
      ? [
          {
            workshopId: mod.workshopId,
            name: mod.name,
            loadTarget: mod.loadTarget,
            status: 'removed' as const,
          },
        ]
      : [],
  );
}

export function computeDiff(
  preset: ModPresetDto | null,
  installedMods: ServerModDto[],
  installedIds: Set<string>,
  mode: ModImportMode,
): PresetDiff {
  if (!preset) {
    return EMPTY_DIFF;
  }

  const { entries, duplicateCount } = dedupePresetEntries(preset);
  const presetItems: DiffItem[] = entries.map(entry => ({
    workshopId: entry.workshopId,
    name: entry.name,
    loadTarget: entry.loadTarget,
    status: installedIds.has(entry.workshopId) ? 'installed' : 'new',
  }));
  const installedCount = presetItems.filter(item => item.status === 'installed').length;

  const removedItems =
    mode === MOD_IMPORT_MODE.REPLACE
      ? findRemovedMods(installedMods, new Set(entries.map(entry => entry.workshopId)))
      : [];

  return {
    diffItems: [...presetItems, ...removedItems],
    newCount: presetItems.length - installedCount,
    installedCount,
    removedCount: removedItems.length,
    duplicateCount,
  };
}

export function notifyImportSuccess(
  data: ImportServerModsResponseDto,
  preset: ModPresetDto,
  mode: ModImportMode,
): void {
  if (mode === MOD_IMPORT_MODE.REPLACE) {
    const presetIds = getPresetWorkshopIds(preset);
    const presetModsOnServer = data.mods.filter(
      mod => mod.workshopId && presetIds.has(mod.workshopId),
    ).length;
    notifySuccess('MODS_PRESET_REPLACED', {
      addedCount: data.added.length,
      keptCount: presetModsOnServer - data.added.length,
      removedCount: data.removedCount,
    });
    return;
  }
  notifySuccess('MODS_BATCH_ADDED', {
    addedCount: data.added.length,
    skippedCount: data.skippedCount,
  });
}
