import { useTranslation } from 'react-i18next';

import { Fingerprint, Trash2 } from 'lucide-react';

import type { SteamSettingsDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';

import { SteamSessionBadge } from './SteamSessionBadge';

interface SteamSessionBannerProps {
  settings: SteamSettingsDto;
  onClearSession: () => void;
  isClearingSession: boolean;
  onLoginSession: () => void;
  isLoggingIn: boolean;
  /** Set while SteamCMD is not configured: the session actions are inert and described by it. */
  disabledReasonId?: string;
}

export function SteamSessionBanner({
  settings,
  onClearSession,
  isClearingSession,
  onLoginSession,
  isLoggingIn,
  disabledReasonId,
}: SteamSessionBannerProps) {
  const { t } = useTranslation();
  const inert = disabledReasonId !== undefined;
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          <Fingerprint className="w-5 h-5" />
        </div>
        <div>
          <div className="text-sm font-semibold text-[var(--color-text-main)]">
            {t('steam.session.bannerTitle')}
          </div>
          <div className="text-xs text-[var(--color-text-muted)]">
            {t('steam.session.bannerDescription')}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SteamSessionBadge status={settings.sessionStatus} />
        {settings.authMode === 'account' &&
          settings.hasPassword &&
          (settings.sessionStatus === 'AUTHENTICATED' ? (
            <Button
              variant="secondary"
              leftIcon={Trash2}
              aria-disabled={inert || undefined}
              aria-describedby={disabledReasonId}
              onClick={inert ? undefined : onClearSession}
              isLoading={isClearingSession}
            >
              {t('steam.session.clear')}
            </Button>
          ) : (
            <Button
              variant="primary"
              leftIcon={Fingerprint}
              aria-disabled={inert || undefined}
              aria-describedby={disabledReasonId}
              onClick={inert ? undefined : onLoginSession}
              isLoading={isLoggingIn}
            >
              {t('steam.session.authenticate')}
            </Button>
          ))}
      </div>
    </div>
  );
}
