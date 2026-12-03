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
}: SteamSettingsFormProps) {
  const { registerForm, handleSubmit, hasChanges, isSaving, ...form } =
    useSteamSettingsForm(settings);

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
      />

      <SteamSessionBanner
        settings={settings}
        onClearSession={onClearSession}
        isClearingSession={isClearingSession}
        onLoginSession={onLoginSession}
        isLoggingIn={isLoggingIn}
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
        <SteamStoragePathsCard settings={settings} form={form} />
        <SteamAppIdsCard settings={settings} form={form} />
      </form>
    </div>
  );
}
