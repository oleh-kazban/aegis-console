import { useTranslation } from 'react-i18next';

import { Button, Notice } from '@aegis/ui';

import type { ConfigEditorMode } from './server-config.types';
import { formatConfigTimestamp } from './server-config.utils';

export interface ConfigLockBannerProps {
  mode: ConfigEditorMode;
  currentHolderName: string | null;
  isBusy: boolean;
  onTakeOver: () => void;
  onDismissLockLost: () => void;
}

export function ConfigLockBanner({
  mode,
  currentHolderName,
  isBusy,
  onTakeOver,
  onDismissLockLost,
}: ConfigLockBannerProps) {
  const { t } = useTranslation();
  switch (mode.kind) {
    case 'running':
      return (
        <Notice variant="warning" title={t('serverSettings.config.lock.runningTitle')}>
          {t('serverSettings.config.lock.runningBody')}
        </Notice>
      );
    case 'locked-by-other':
      return (
        <Notice
          variant="info"
          title={t('serverSettings.config.lock.lockedByOtherTitle', {
            name: mode.holderName,
            time: formatConfigTimestamp(mode.acquiredAt),
          })}
          action={
            <Button type="button" variant="secondary" disabled={isBusy} onClick={onTakeOver}>
              {t('serverSettings.config.takeOver')}
            </Button>
          }
        >
          {t('serverSettings.config.lock.lockedByOtherBody')}
        </Notice>
      );
    case 'lock-lost':
      return (
        <Notice
          variant="danger"
          title={t('serverSettings.config.lock.lostTitle')}
          onClose={onDismissLockLost}
          closeLabel={t('serverSettings.config.lock.dismiss')}
        >
          {currentHolderName
            ? t('serverSettings.config.lock.lostTookOver', { name: currentHolderName })
            : t('serverSettings.config.lock.lostExpired')}
        </Notice>
      );
    case 'missing':
      return (
        <Notice variant="warning" title={t('serverSettings.config.lock.missingTitle')}>
          {mode.serverRunning
            ? t('serverSettings.config.lock.missingRunning')
            : t('serverSettings.config.lock.missingStopped')}
        </Notice>
      );
    case 'viewing':
    case 'editing':
      return null;
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}
