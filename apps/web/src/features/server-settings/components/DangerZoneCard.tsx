import { useTranslation } from 'react-i18next';

import { AlertTriangle, Trash2 } from 'lucide-react';

import { Button } from '@aegis/ui';

interface DangerZoneCardProps {
  isServerLocked: boolean;
  isDeleteDisabled: boolean;
  onDelete: () => void;
}

export function DangerZoneCard({
  isServerLocked,
  isDeleteDisabled,
  onDelete,
}: DangerZoneCardProps) {
  const { t } = useTranslation();
  return (
    <div className="rounded-2xl border border-dashed border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-light)]/20 p-6 space-y-4">
      <div className="flex items-center gap-3 text-[var(--color-status-danger)]">
        <AlertTriangle className="w-5 h-5 shrink-0" />
        <h2 className="text-base font-semibold">{t('serverSettings.delete.zoneTitle')}</h2>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text-main)]">
            {t('serverSettings.delete.title')}
          </h3>
          <p className="text-xs text-[var(--color-text-muted)]">
            {t('serverSettings.delete.description')}
          </p>
          {isServerLocked && (
            <p className="mt-1 text-xs text-[var(--color-status-danger)] font-medium">
              {t('serverSettings.delete.lockedHint')}
            </p>
          )}
        </div>
        <Button
          variant="primary"
          destructive
          leftIcon={Trash2}
          disabled={isDeleteDisabled}
          onClick={onDelete}
        >
          {t('serverSettings.delete.button')}
        </Button>
      </div>
    </div>
  );
}
