import {
  type AddServerModDto,
  MOD_LOAD_TARGET,
  MOD_SOURCE_TYPE,
  type ModLoadTarget,
  type WorkshopResolvedItemDto,
} from '@aegis/api-contracts';
import type { SelectOption } from '@aegis/ui';

export const LOAD_TARGET_OPTIONS: SelectOption<ModLoadTarget>[] = [
  { value: MOD_LOAD_TARGET.CLIENT_SERVER, label: 'Client & Server (-mod=)' },
  { value: MOD_LOAD_TARGET.SERVER_ONLY, label: 'Server Only (-serverMod=)' },
];

export const MODAL_TITLE_BY_TARGET: Record<ModLoadTarget, string> = {
  [MOD_LOAD_TARGET.CLIENT_SERVER]: 'Add Client & Server Mod',
  [MOD_LOAD_TARGET.SERVER_ONLY]: 'Add Server-Only Mod',
  [MOD_LOAD_TARGET.CLIENT_OPTIONAL]: 'Add Client-Optional Mod',
};

export function formatModSize(sizeBytes: number | null): string {
  if (sizeBytes === null || sizeBytes <= 0) return 'Unknown size';
  const mb = sizeBytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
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
    errors.name = 'Mod name is required.';
  }
  const trimmedFolder = folderName.trim();
  if (!trimmedFolder) {
    errors.folderName = 'Mod folder name is required.';
  } else if (!trimmedFolder.startsWith('@') || trimmedFolder.length < 2) {
    errors.folderName = 'Mod folder name must start with @ and include at least one character.';
  } else if (trimmedFolder.includes('..') || /[;/\\\0]/.test(trimmedFolder)) {
    errors.folderName = 'Mod folder name contains forbidden characters.';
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
