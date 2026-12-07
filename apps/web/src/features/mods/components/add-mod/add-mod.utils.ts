import {
  type AddServerModDto,
  MOD_LOAD_TARGET,
  MOD_SOURCE_TYPE,
  type ModLoadTarget,
  type WorkshopResolvedItemDto,
} from '@aegis/api-contracts';
import type { SelectOption } from '@aegis/ui';
import { i18n } from '@aegis/web/core/i18n';

// Labels are getters, so they are read in the current language when rendered.
export const LOAD_TARGET_OPTIONS: SelectOption<ModLoadTarget>[] = [
  {
    value: MOD_LOAD_TARGET.CLIENT_SERVER,
    get label() {
      return i18n.t('mods.targets.clientServerFlag');
    },
  },
  {
    value: MOD_LOAD_TARGET.SERVER_ONLY,
    get label() {
      return i18n.t('mods.targets.serverOnlyFlag');
    },
  },
];

export const MODAL_TITLE_BY_TARGET: Record<ModLoadTarget, string> = {
  get [MOD_LOAD_TARGET.CLIENT_SERVER]() {
    return i18n.t('mods.addMod.titles.clientServer');
  },
  get [MOD_LOAD_TARGET.SERVER_ONLY]() {
    return i18n.t('mods.addMod.titles.serverOnly');
  },
  get [MOD_LOAD_TARGET.CLIENT_OPTIONAL]() {
    return i18n.t('mods.addMod.titles.clientOptional');
  },
};

export function formatModSize(sizeBytes: number | null): string {
  if (sizeBytes === null || sizeBytes <= 0) return i18n.t('mods.size.unknown');
  const mb = sizeBytes / (1024 * 1024);
  if (mb >= 1024) return i18n.t('mods.size.gigabytes', { value: (mb / 1024).toFixed(2) });
  return i18n.t('mods.size.megabytes', { value: mb.toFixed(1) });
}

export function toggleIdInSet(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

export function validateLocalModForm({
  name,
  folderName,
}: {
  name: string;
  folderName: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!name.trim()) {
    errors.name = i18n.t('mods.validation.nameRequired');
  }
  const trimmedFolder = folderName.trim();
  if (!trimmedFolder) {
    errors.folderName = i18n.t('mods.validation.folderRequired');
  } else if (!trimmedFolder.startsWith('@') || trimmedFolder.length < 2) {
    errors.folderName = i18n.t('mods.validation.folderFormat');
  } else if (trimmedFolder.includes('..') || /[;/\\\0]/.test(trimmedFolder)) {
    errors.folderName = i18n.t('mods.validation.folderForbidden');
  }
  return errors;
}

export function toBatchAddMods(
  items: WorkshopResolvedItemDto[],
  loadTarget: ModLoadTarget,
  markAsInstalled: boolean,
): Extract<AddServerModDto, { sourceType: 'workshop' }>[] {
  return items.map(item => ({
    sourceType: MOD_SOURCE_TYPE.WORKSHOP,
    workshopId: item.workshopId,
    name: item.name,
    folderName: item.suggestedFolderName,
    loadTarget,
    enabled: true,
    sizeBytes: item.sizeBytes,
    remoteUpdatedAt: item.remoteUpdatedAt,
    markAsInstalled,
  }));
}
