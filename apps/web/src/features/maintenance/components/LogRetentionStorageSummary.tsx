import { useTranslation } from 'react-i18next';

import { Archive, HardDrive } from 'lucide-react';

import type { LogStorageCategory, ServerLogStorageDto } from '@aegis/api-contracts';
import { formatFileSize } from '@aegis/ui';

export interface LogRetentionStorageSummaryProps {
  storage: ServerLogStorageDto;
}

const CATEGORIES: readonly LogStorageCategory[] = ['rpt', 'adm', 'script', 'crash', 'dump'];

export function LogRetentionStorageSummary({ storage }: LogRetentionStorageSummaryProps) {
  const { t } = useTranslation();

  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-muted)]">
            <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('maintenance.logRetention.storage.totalLabel')}</span>
          </div>
          <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--color-text-main)]">
            {formatFileSize(storage.totalBytes)}
          </p>
        </div>

        <div>
          <div className="text-xs font-medium text-[var(--color-text-muted)]">
            {t('maintenance.logRetention.storage.hotLabel')}
          </div>
          <p className="mt-1 text-sm font-medium tabular-nums text-[var(--color-text-main)]">
            {formatFileSize(storage.hot.totalBytes)}{' '}
            <span className="text-[var(--color-text-muted)]">
              ({t('maintenance.logRetention.storage.files', { count: storage.hot.fileCount })})
            </span>
          </p>
        </div>

        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-muted)]">
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('maintenance.logRetention.storage.archivesLabel')}</span>
          </div>
          <p className="mt-1 text-sm font-medium tabular-nums text-[var(--color-text-main)]">
            {formatFileSize(storage.archives.totalBytes)}{' '}
            <span className="text-[var(--color-text-muted)]">
              ({t('maintenance.logRetention.storage.files', { count: storage.archives.fileCount })})
            </span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
        {CATEGORIES.map(category => {
          const bucket = storage.categories[category];
          return (
            <span
              key={category}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-xs tabular-nums text-[var(--color-text-secondary)]"
            >
              <span className="font-medium text-[var(--color-text-main)]">
                {t(`maintenance.logRetention.storage.${category}`)}
              </span>
              <span>
                {bucket.fileCount} · {formatFileSize(bucket.totalBytes)}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
