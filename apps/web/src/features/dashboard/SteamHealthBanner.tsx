import { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { QueryClientContext } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Settings, X } from 'lucide-react';

import { Button, Notice } from '@aegis/ui';
import { useNotificationStore } from '@aegis/web/core';

import { useSteamCmdHealth } from '../steam';

const DISMISS_STORAGE_KEY = 'aegis.steamcmd-health-banner.dismissed';
const NOTIFICATION_ID = 'steamcmd-startup-health';

function readDismissed(): boolean {
  try {
    return sessionStorage.getItem(DISMISS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function SteamHealthBannerInner() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { health } = useSteamCmdHealth();
  const addNotification = useNotificationStore(state => state.addNotification);
  const [dismissed, setDismissed] = useState(readDismissed);

  const hasIssue = Boolean(health && health.status !== 'ready');

  useEffect(() => {
    if (!hasIssue || !health) return;
    addNotification({
      id: NOTIFICATION_ID,
      severity: 'warning',
      title: t('dashboard.steamHealth.title'),
      description: health.reason ?? t(`steam.health.status.${health.status}`),
    });
  }, [addNotification, hasIssue, health, t]);

  if (!hasIssue || !health || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // sessionStorage unavailable
    }
  };

  return (
    <Notice variant="warning" title={t('dashboard.steamHealth.title')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm">
          {health.reason ?? t(`steam.health.status.${health.status}`)}{' '}
          {t('dashboard.steamHealth.description')}
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            leftIcon={Settings}
            onClick={() => void navigate({ to: '/settings/steam' })}
          >
            {t('dashboard.steamHealth.configure')}
          </Button>
          <Button
            variant="ghost"
            aria-label={t('dashboard.steamHealth.dismiss')}
            onClick={handleDismiss}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </Notice>
  );
}

export function SteamHealthBanner() {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient) return null;
  return <SteamHealthBannerInner />;
}
