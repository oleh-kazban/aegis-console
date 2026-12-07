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
}

export function SteamSessionBanner({
  settings,
  onClearSession,
  isClearingSession,
  onLoginSession,
  isLoggingIn,
}: SteamSessionBannerProps) {
  const { t } = useTranslation();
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
              onClick={onClearSession}
              isLoading={isClearingSession}
            >
              {t('steam.session.clear')}
            </Button>
          ) : (
            <Button
              variant="primary"
              leftIcon={Fingerprint}
              onClick={onLoginSession}
              isLoading={isLoggingIn}
            >
              {t('steam.session.authenticate')}
            </Button>
          ))}
      </div>
    </div>
  );
}
