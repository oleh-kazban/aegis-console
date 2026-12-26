import type { SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { Save, Terminal, Trash2 } from 'lucide-react';

import { Button } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';

import { SteamSessionBadge } from './SteamSessionBadge';

interface SteamSettingsHeaderProps {
  sessionStatus: string;
  onClearSession: () => void;
  isClearingSession: boolean;
  onRunDiagnostics: () => void;
  isRunningDiagnostics: boolean;
  hasChanges: boolean;
  isSaving: boolean;
  onSave: (e: SyntheticEvent) => void;
  /** Set while SteamCMD is not configured: the session actions are inert and described by it. */
  disabledReasonId?: string;
}

export function SteamSettingsHeader({
  sessionStatus,
  onClearSession,
  isClearingSession,
  onRunDiagnostics,
  isRunningDiagnostics,
  hasChanges,
  isSaving,
  onSave,
  disabledReasonId,
}: SteamSettingsHeaderProps) {
  const { t } = useTranslation();
  const inert = disabledReasonId !== undefined;
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--color-border)]">
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('steam.page.title')}
          </h1>
          <SteamSessionBadge status={sessionStatus} />
        </div>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          {t('steam.page.subtitle')}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          leftIcon={Trash2}
          aria-disabled={inert || undefined}
          aria-describedby={disabledReasonId}
          onClick={inert ? undefined : onClearSession}
          isLoading={isClearingSession}
        >
          {t('steam.page.clearTokens')}
        </Button>
        <Button
          variant="secondary"
          leftIcon={Terminal}
          aria-disabled={inert || undefined}
          aria-describedby={disabledReasonId}
          onClick={inert ? undefined : onRunDiagnostics}
          isLoading={isRunningDiagnostics}
        >
          {t('steam.page.runDiagnostics')}
        </Button>
        <SaveButton leftIcon={Save} hasChanges={hasChanges} isPending={isSaving} onClick={onSave}>
          {t('steam.page.save')}
        </SaveButton>
      </div>
    </div>
  );
}
