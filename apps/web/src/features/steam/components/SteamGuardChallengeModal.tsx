import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { KeyRound, Radio, ShieldAlert } from 'lucide-react';

import type { SteamChallengeEventDto } from '@aegis/api-contracts';
import { Button, Input, Modal, ProgressBar } from '@aegis/ui';

export interface SteamGuardChallengeModalProps {
  challenge: SteamChallengeEventDto | null;
  onSubmitOtp: (code: string) => Promise<void>;
  onAbort: () => void;
}

interface SteamGuardChallengeDialogProps {
  challenge: SteamChallengeEventDto;
  onSubmitOtp: (code: string) => Promise<void>;
  onAbort: () => void;
}

function SteamGuardChallengeDialog({
  challenge,
  onSubmitOtp,
  onAbort,
}: SteamGuardChallengeDialogProps) {
  const { t } = useTranslation();
  const [otpCode, setOtpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [remainingSeconds, setRemainingSeconds] = useState(challenge.timeoutSeconds);

  useEffect(() => {
    const interval = setInterval(() => {
      setRemainingSeconds(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  const isOtp = challenge.type === 'OTP_CODE';
  const totalSeconds = challenge.timeoutSeconds;
  const progressPercent = Math.max(0, Math.min(100, (remainingSeconds / totalSeconds) * 100));

  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 5);
    setOtpCode(raw);
  };

  const handleSubmit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    if (otpCode.length !== 5 || submitting || submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmitOtp(otpCode);
    } catch {
      // Error handled in parent/hook
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      size="sm"
      title={isOtp ? t('steam.guard.otpTitle') : t('steam.guard.pushTitle')}
      description={isOtp ? t('steam.guard.otpDescription') : t('steam.guard.pushDescription')}
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          {isOtp ? <KeyRound className="w-5 h-5" /> : <Radio className="w-5 h-5 animate-pulse" />}
        </div>
      }
      isBusy={submitting}
      onClose={onAbort}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex justify-between text-xs text-[var(--color-text-muted)] font-mono">
            <span>{t('steam.guard.timeout')}</span>
            <span className={remainingSeconds < 20 ? 'text-[var(--color-danger)] font-bold' : ''}>
              {t('steam.guard.remaining', { seconds: remainingSeconds })}
            </span>
          </div>
          <ProgressBar
            value={progressPercent}
            size="sm"
            aria-label={t('steam.guard.timeoutLabel')}
            variant={remainingSeconds < 20 ? 'danger' : 'primary'}
          />
        </div>

        {isOtp ? (
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <Input
                label={t('steam.guard.codeLabel')}
                placeholder={t('steam.guard.codePlaceholder')}
                value={otpCode}
                onChange={handleOtpChange}
                maxLength={5}
                className="font-mono text-center text-lg tracking-widest uppercase"
              />
              <p className="text-xs text-[var(--color-text-muted)]">{t('steam.guard.codeHint')}</p>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="ghost" type="button" onClick={onAbort}>
                {t('common.actions.cancel')}
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={otpCode.length !== 5 || submitting || remainingSeconds === 0}
                isLoading={submitting}
              >
                {t('steam.guard.submit')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-5 text-center py-4">
            <div className="flex justify-center">
              <div className="relative flex items-center justify-center w-20 h-20 rounded-full bg-[var(--color-primary-light)] text-[var(--color-primary)]">
                <Radio className="w-10 h-10 animate-ping absolute opacity-30" />
                <ShieldAlert className="w-8 h-8 relative z-10" />
              </div>
            </div>

            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-sm font-medium text-[var(--color-text-main)]">
                {t('steam.guard.waiting')}
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">{t('steam.guard.pushHint')}</p>
            </div>

            <div className="flex justify-center pt-2">
              <Button variant="ghost" onClick={onAbort}>
                {t('steam.guard.cancelLogin')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function SteamGuardChallengeModal(props: SteamGuardChallengeModalProps) {
  if (!props.challenge) return null;
  return (
    <SteamGuardChallengeDialog
      key={props.challenge.challengeId}
      challenge={props.challenge}
      onSubmitOtp={props.onSubmitOtp}
      onAbort={props.onAbort}
    />
  );
}
