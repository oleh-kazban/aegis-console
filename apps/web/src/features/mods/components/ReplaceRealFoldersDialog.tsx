import { useTranslation } from 'react-i18next';

import type { ServerModDto } from '@aegis/api-contracts';
import { Confirmation } from '@aegis/ui';

const MAX_LISTED = 100;
const BACKUP_PATTERN = '@folder.bak-YYYYMMDD-HHMMSS';

export function ReplaceRealFoldersDialog({
  mods,
  isLoading,
  remaining = 0,
  onConfirm,
  onCancel,
}: {
  mods: ServerModDto[];
  isLoading: boolean;
  /** Real folders beyond this run's cap; they stay in the banner. */
  remaining?: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const listed = mods.slice(0, MAX_LISTED);
  const hidden = mods.length - listed.length;

  return (
    <Confirmation
      title={t('mods.replace.title')}
      description={
        <div className="space-y-3">
          <p>{t('mods.replace.description')}</p>
          <ul
            role="list"
            tabIndex={0} // NOSONAR: a scrollable area must be reachable by keyboard
            aria-label={t('mods.replace.listLabel')}
            className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-[var(--color-border)] p-2 text-xs"
          >
            {listed.map(mod => (
              <li key={mod.id} className="break-all">
                <code className="font-mono text-[var(--color-text-main)]">
                  {mod.folderName ?? mod.name}
                </code>{' '}
                <span className="text-[var(--color-text-muted)]">{mod.name}</span>
              </li>
            ))}
            {hidden > 0 && (
              <li className="text-[var(--color-text-muted)]">
                {t('shell.tasks.andMore', { count: hidden })}
              </li>
            )}
          </ul>
          {remaining > 0 && (
            <p>{t('mods.replace.batchLimit', { count: mods.length, remaining })}</p>
          )}
          <p>{t('mods.replace.backupName', { pattern: BACKUP_PATTERN })}</p>
        </div>
      }
      variant="primary"
      confirmLabel={t('mods.replace.confirm')}
      cancelLabel={t('common.actions.cancel')}
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
