import { useTranslation } from 'react-i18next';

import type { WorkshopResolvedItemDto } from '@aegis/api-contracts';
import { Checkbox, Tag } from '@aegis/ui';

import { formatModSize } from './add-mod.utils';

export function ResolvedWorkshopItemList({
  items,
  installedWorkshopIds,
  selectedIds,
  onToggleItem,
}: {
  items: WorkshopResolvedItemDto[];
  installedWorkshopIds: Set<string>;
  selectedIds: Set<string>;
  onToggleItem: (workshopId: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="max-h-60 overflow-y-auto divide-y divide-[var(--color-border-subtle)] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
      {items.map(item => {
        const isInstalled = installedWorkshopIds.has(item.workshopId);
        const isChecked = isInstalled || selectedIds.has(item.workshopId);
        return (
          <div
            key={item.workshopId}
            className="flex items-start justify-between gap-3 p-3 hover:bg-[var(--color-surface-subtle)]/40"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Checkbox
                checked={isChecked}
                disabled={isInstalled}
                aria-label={t('mods.addMod.selectItem', { name: item.name })}
                onChange={() => onToggleItem(item.workshopId)}
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--color-text-main)] truncate">
                  {item.name}
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-0.5 text-caption text-[var(--color-text-muted)] font-mono">
                  <span>{t('mods.addMod.itemId', { id: item.workshopId })}</span>
                  <span>•</span>
                  <span>{item.suggestedFolderName}</span>
                  <span>•</span>
                  <span>{formatModSize(item.sizeBytes)}</span>
                </div>
              </div>
            </div>
            {isInstalled && (
              <Tag variant="subtle" color="default">
                {t('mods.addMod.alreadyAdded')}
              </Tag>
            )}
          </div>
        );
      })}
    </div>
  );
}
