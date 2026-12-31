import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { SteamSettingsDto } from '@aegis/api-contracts';

import { useSteamSettingsForm } from '../hooks/useSteamSettingsForm';

import { SteamAppIdsCard } from './SteamAppIdsCard';
import { SteamAuthCard } from './SteamAuthCard';
import { SteamSessionBanner } from './SteamSessionBanner';
import { SteamSettingsHeader } from './SteamSettingsHeader';
import { SteamStoragePathsCard } from './SteamStoragePathsCard';

interface SteamSettingsFormProps {
  settings: SteamSettingsDto;
  onClearSession: () => void;
  isClearingSession: boolean;
  onLoginSession: () => void;
  isLoggingIn: boolean;
  onRunDiagnostics: () => void;
  isRunningDiagnostics: boolean;
  failureMessage: string | null;
  /** Version that diagnostics reported for the saved SteamCMD path. */
  steamCmdVersion?: string;
}

export function SteamSettingsForm({
  settings,
  onClearSession,
  isClearingSession,
  onLoginSession,
  isLoggingIn,
  onRunDiagnostics,
  isRunningDiagnostics,
  failureMessage,
  steamCmdVersion,
}: SteamSettingsFormProps) {
  const { registerForm, handleSubmit, hasChanges, isSaving, ...form } =
    useSteamSettingsForm(settings);
  const { t } = useTranslation();
  const reasonId = useId();
  const disabledReasonId = settings.steamCmdPath === null ? reasonId : undefined;

  return (
    <div className="space-y-6">
      <SteamSettingsHeader
        sessionStatus={settings.sessionStatus}
        onClearSession={onClearSession}
        isClearingSession={isClearingSession}
        onRunDiagnostics={onRunDiagnostics}
        isRunningDiagnostics={isRunningDiagnostics}
        hasChanges={hasChanges}
        isSaving={isSaving}
        onSave={handleSubmit}
        disabledReasonId={disabledReasonId}
      />

      {disabledReasonId && (
        <p id={reasonId} className="text-xs text-[var(--color-text-muted)] sm:text-right">
          {t('steam.session.steamCmdNotConfigured')}
        </p>
      )}

      <SteamSessionBanner
        settings={settings}
        onClearSession={onClearSession}
        isClearingSession={isClearingSession}
        onLoginSession={onLoginSession}
        isLoggingIn={isLoggingIn}
        disabledReasonId={disabledReasonId}
      />

      {failureMessage && (
        <p
          role="alert"
          className="text-sm px-4 py-3 rounded-xl border border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-light)] text-[var(--color-status-danger)]"
        >
          {failureMessage}
        </p>
      )}

      <form ref={registerForm} noValidate onSubmit={handleSubmit} className="space-y-6">
        <SteamAuthCard settings={settings} form={form} />
        <SteamStoragePathsCard settings={settings} form={form} steamCmdVersion={steamCmdVersion} />
        <SteamAppIdsCard settings={settings} form={form} />
      </form>
    </div>
  );
}
