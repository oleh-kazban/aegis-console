import { useTranslation } from 'react-i18next';

import type { BackgroundTaskDto } from '@aegis/api-contracts';
import { Loader } from '@aegis/ui';
import { findCurrentItem, formatStageWithTime } from '@aegis/web/core';

/** The current mod with its stage and a running elapsed time; no per-mod percentage. */
export function CurrentModLine({ task, now }: { task: BackgroundTaskDto; now: number }) {
  const { t } = useTranslation();
  const item = findCurrentItem(task.progress.items);
  if (!item) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
      <span
        className="flex min-w-0 items-center gap-1.5 text-[var(--color-text-main)]"
        title={t('shell.tasks.currentMod', { name: item.name })}
      >
        <Loader size="sm" decorative />
        <span className="truncate">{item.name}</span>
      </span>
      <span className="shrink-0 tabular-nums text-[var(--color-text-secondary)]">
        {formatStageWithTime(item, now)}
      </span>
    </div>
  );
}
