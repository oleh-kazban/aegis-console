import { useTranslation } from 'react-i18next';

import { Button, Notice } from '@aegis/ui';

import { useSteamAuthChallenge } from '../hooks/useSteamAuthChallenge';

/** Persistent, non-dismissable banner shown under the header while a Steam Guard challenge is active. */
export function SteamGuardNotice() {
  const { t } = useTranslation();
  const { activeChallenge, openDialog } = useSteamAuthChallenge();
  if (!activeChallenge) return null;

  const isOtp = activeChallenge.type === 'OTP_CODE';
  return (
    <div className="sticky top-16 lg:top-19 z-10 bg-[var(--color-canvas)] px-4 sm:px-6 lg:px-8 pt-3">
      <Notice
        variant="info"
        title={t(isOtp ? 'steam.toasts.otpTitle' : 'steam.toasts.pushTitle')}
        action={
          <Button variant="primary" onClick={openDialog}>
            {t(isOtp ? 'steam.guard.noticeAction' : 'steam.guard.noticeActionPush')}
          </Button>
        }
      >
        {t(isOtp ? 'steam.toasts.otpDescription' : 'steam.toasts.pushDescription')}
      </Notice>
    </div>
  );
}
