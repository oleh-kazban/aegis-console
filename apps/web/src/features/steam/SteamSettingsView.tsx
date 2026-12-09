import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { SteamSettingsDto } from '@aegis/api-contracts';
import { PageContainer } from '@aegis/web/components';

import { SteamDiagnosticsModal } from './components/SteamDiagnosticsModal';
import { SteamSettingsForm } from './components/SteamSettingsForm';
import { resolveAuthFailureMessage, useSteamAuthChallenge } from './hooks/useSteamAuthChallenge';
import { useSteamSessionActions } from './hooks/useSteamSessionActions';

export function SteamSettingsView() {
  const { t } = useTranslation();
  const { activeChallenge, authFailure, clearAuthFailure, openDialog } = useSteamAuthChallenge();

  // The shared dialog opens over this page on a challenge (elsewhere only via the notice).
  const challengeId = activeChallenge?.challengeId;
  useEffect(() => {
    if (challengeId !== undefined) openDialog();
    // openDialog changes with every challenge; depending on it would reopen the dialog after an abort.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challengeId]);

  const actions = useSteamSessionActions({ clearAuthFailure });

  const { data: settings } = useQuery<SteamSettingsDto>({
    queryKey: ['steam-settings'],
    queryFn: () => apiClient.steam.getSettings(),
  });

  return (
    <PageContainer>
      {settings ? (
        <SteamSettingsForm
          key={`${settings.id}-${String(settings.updatedAt)}`}
          settings={settings}
          onClearSession={actions.handleClearSession}
          isClearingSession={actions.isClearingSession}
          onLoginSession={actions.handleLoginSession}
          isLoggingIn={actions.isLoggingIn}
          onRunDiagnostics={actions.handleRunDiagnostics}
          isRunningDiagnostics={actions.isRunningDiagnostics}
          failureMessage={authFailure ? resolveAuthFailureMessage(authFailure) : null}
        />
      ) : (
        <div className="py-12 flex justify-center text-sm text-[var(--color-text-muted)]">
          {t('steam.page.loading')}
        </div>
      )}

      {/* Steam Diagnostics Modal */}
      <SteamDiagnosticsModal
        isOpen={actions.isDiagOpen}
        result={actions.diagResult}
        isLoading={actions.isRunningDiagnostics}
        onClose={actions.closeDiag}
        notConfigured={{
          workshop: settings?.steamWorkshopPath === null,
          meta: settings?.steamMetaPath === null,
        }}
      />
    </PageContainer>
  );
}
