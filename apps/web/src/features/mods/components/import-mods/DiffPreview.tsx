import { useTranslation } from 'react-i18next';

import { MOD_IMPORT_MODE, type ModImportMode, type ModPresetDto } from '@aegis/api-contracts';
import { Tag } from '@aegis/ui';

import { getTargetLabel } from '../../mods.columns';

import type { PresetDiff } from './import-preset.utils';

export function DiffPreview({
  preset,
  diff,
  strategy,
}: {
  preset: ModPresetDto;
  diff: PresetDiff;
  strategy: ModImportMode;
}) {
  const { t } = useTranslation();
  const { diffItems, newCount, installedCount, removedCount, duplicateCount } = diff;
  const isReplace = strategy === MOD_IMPORT_MODE.REPLACE;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--color-text-main)]">
          {t('mods.import.diff.title')}
        </span>
        <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
          <span>
            {t('mods.import.diff.clientServerTotal', { total: preset.steamWsMods.length })}
          </span>
          <span>•</span>
          <span>
            {t('mods.import.diff.serverOnlyTotal', { total: preset.steamWsServerMods.length })}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          <span className="text-[var(--color-text-muted)] block text-caption">
            {t('mods.import.diff.toAdd')}
          </span>
          <span className="font-semibold text-[var(--color-status-success)]">{newCount}</span>
        </div>
        <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          <span className="text-[var(--color-text-muted)] block text-caption">
            {t('mods.import.diff.installed')}
          </span>
          <span className="font-semibold text-[var(--color-text-main)]">{installedCount}</span>
        </div>
        <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          <span className="text-[var(--color-text-muted)] block text-caption">
            {isReplace ? t('mods.import.diff.toRemove') : t('mods.import.diff.skipped')}
          </span>
          <span
            className={`font-semibold ${isReplace && removedCount > 0 ? 'text-[var(--color-status-warning)]' : 'text-[var(--color-text-muted)]'}`}
          >
            {isReplace ? removedCount : installedCount + duplicateCount}
          </span>
        </div>
      </div>

      {duplicateCount > 0 && (
        <p className="text-caption text-[var(--color-text-muted)]">
          {t('mods.import.diff.duplicates', { count: duplicateCount })}
        </p>
      )}

      <div className="max-h-56 overflow-y-auto divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
        {diffItems.map(item => (
          <div
            key={`${item.status}-${item.workshopId}`}
            className="flex items-center justify-between p-2.5 text-xs gap-3"
          >
            <div className="flex flex-col min-w-0 text-left">
              <span className="font-medium text-[var(--color-text-main)] truncate">
                {item.name}
              </span>
              <span className="text-caption text-[var(--color-text-muted)]">
                {t('mods.itemMeta', {
                  id: item.workshopId,
                  target: getTargetLabel(item.loadTarget).label,
                })}
              </span>
            </div>

            <div className="shrink-0">
              {item.status === 'new' && (
                <Tag color="success">{t('mods.import.diff.statusNew')}</Tag>
              )}
              {item.status === 'installed' && (
                <Tag color="default">{t('mods.import.diff.statusInstalled')}</Tag>
              )}
              {item.status === 'removed' && (
                <Tag color="warning">{t('mods.import.diff.statusRemoved')}</Tag>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
