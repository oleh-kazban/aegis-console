import { MOD_IMPORT_MODE, type ModImportMode, type ModPresetDto } from '@aegis/api-contracts';
import { Tag } from '@aegis/ui';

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
  const { diffItems, newCount, installedCount, removedCount, duplicateCount } = diff;
  const isReplace = strategy === MOD_IMPORT_MODE.REPLACE;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--color-text-main)]">Diff Preview</span>
        <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
          <span>{preset.steamWsMods.length} Client & Server</span>
          <span>•</span>
          <span>{preset.steamWsServerMods.length} Server-Only</span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          <span className="text-[var(--color-text-muted)] block text-[11px]">To Add</span>
          <span className="font-semibold text-[var(--color-status-success)]">{newCount}</span>
        </div>
        <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          <span className="text-[var(--color-text-muted)] block text-[11px]">Installed</span>
          <span className="font-semibold text-[var(--color-text-main)]">{installedCount}</span>
        </div>
        <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          <span className="text-[var(--color-text-muted)] block text-[11px]">
            {isReplace ? 'To Remove' : 'Skipped'}
          </span>
          <span
            className={`font-semibold ${isReplace && removedCount > 0 ? 'text-[var(--color-status-warning)]' : 'text-[var(--color-text-muted)]'}`}
          >
            {isReplace ? removedCount : installedCount + duplicateCount}
          </span>
        </div>
      </div>

      {duplicateCount > 0 && (
        <p className="text-[11px] text-[var(--color-text-muted)]">
          {duplicateCount} duplicate preset entr{duplicateCount === 1 ? 'y' : 'ies'} will be
          ignored; the first occurrence of each Workshop ID is used.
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
              <span className="text-[11px] text-[var(--color-text-muted)]">
                ID: {item.workshopId} • {item.targetLabel}
              </span>
            </div>

            <div className="shrink-0">
              {item.status === 'new' && <Tag color="success">New</Tag>}
              {item.status === 'installed' && <Tag color="default">Already Installed</Tag>}
              {item.status === 'removed' && <Tag color="warning">Will be removed</Tag>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
