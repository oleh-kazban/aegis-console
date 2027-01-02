import { type SubmitEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  type AppLocale,
  STOP_DELAY_PRESETS_SEC,
  STOP_MESSAGE_MAX_LENGTH,
  type StopServerRequestDto,
  stopServerRequestSchema,
} from '@aegis/api-contracts';
import { Button, Input, Modal } from '@aegis/ui';

import { GRACEFUL_STOP_COPY, type GracefulStopKind } from '../graceful-stop.copy';
import { formatDelayPreset } from '../maintenance.utils';

export interface StopServerDialogProps {
  /** Stop on its own, or the stop part of a restart (wording only). @default 'stop' */
  kind?: GracefulStopKind;
  serverName: string;
  /** The server's player message language, for the placeholder. @default 'en-US' */
  language?: AppLocale;
  isPending: boolean;
  /** Resolved `fieldErrors` of the last failed request (inline, feedback contract). */
  fieldErrors: Record<string, string>;
  onSubmit: (request: StopServerRequestDto) => void;
  onClose: () => void;
}

/**
 * Stop / Restart dialog (DSM-00171/00172): now, or after a preset delay with an in-game warning
 * that may be customised. Validates with the same schema as the API before sending.
 */
export function StopServerDialog({
  kind = 'stop',
  serverName,
  language = 'en-US',
  isPending,
  fieldErrors,
  onSubmit,
  onClose,
}: StopServerDialogProps) {
  const messageRef = useRef<HTMLInputElement>(null);
  const [delaySec, setDelaySec] = useState<number>(STOP_DELAY_PRESETS_SEC[0]);
  const [message, setMessage] = useState('');
  const [clientError, setClientError] = useState<string | null>(null);

  const { t } = useTranslation();
  const copy = GRACEFUL_STOP_COPY[kind];
  const isDelayed = delaySec > 0;
  const messageError =
    (clientError ?? fieldErrors.message) ? t('maintenance.dialog.warningInvalid') : undefined;
  const delayError = fieldErrors.delaySec;

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending) {
      return;
    }
    const request: StopServerRequestDto =
      isDelayed && message.trim() ? { delaySec, message } : { delaySec };
    const parsed = stopServerRequestSchema.safeParse(request);
    if (!parsed.success) {
      setClientError(parsed.error.issues[0].message);
      messageRef.current?.focus();
      return;
    }
    setClientError(null);
    onSubmit(request);
  };

  return (
    <Modal
      title={t(`maintenance.${kind}.dialogTitle`, { name: serverName })}
      description={t(`maintenance.${kind}.dialogSubtitle`)}
      isBusy={isPending}
      onClose={onClose}
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-5">
        <fieldset>
          <legend className="text-xs font-medium text-[var(--color-text-main)]">
            {t('maintenance.dialog.when')}
          </legend>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {STOP_DELAY_PRESETS_SEC.map(preset => (
              <label
                key={preset}
                className="flex cursor-pointer items-center justify-center rounded-lg border border-[var(--color-border)] px-2 py-2 text-sm text-[var(--color-text-main)] has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-primary-light)] has-[:checked]:font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-primary)]"
              >
                <input
                  type="radio"
                  name="stop-delay"
                  value={preset}
                  checked={delaySec === preset}
                  disabled={isPending}
                  onChange={() => {
                    setDelaySec(preset);
                    setClientError(null);
                  }}
                  className="sr-only"
                />
                {formatDelayPreset(preset)}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
            {isDelayed
              ? t(`maintenance.${kind}.delayedSummary`, {
                  // Presets are whole minutes.
                  delay: t('maintenance.delay.minutes', { count: delaySec / 60 }),
                })
              : t(`maintenance.${kind}.nowSummary`)}
          </p>
          {delayError && (
            <p role="alert" className="mt-1 text-xs text-[var(--color-danger)]">
              {delayError}
            </p>
          )}
        </fieldset>

        {isDelayed && (
          <Input
            ref={messageRef}
            label={t('maintenance.dialog.warningLabel')}
            placeholder={copy.defaultWarning(delaySec, language)}
            value={message}
            maxLength={STOP_MESSAGE_MAX_LENGTH}
            disabled={isPending}
            error={messageError}
            onChange={event => {
              setMessage(event.target.value);
              setClientError(null);
            }}
          />
        )}

        <div className="flex justify-end gap-2.5">
          <Button variant="secondary" disabled={isPending} onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            destructive
            leftIcon={copy.icon}
            isLoading={isPending}
          >
            {isDelayed
              ? t(`maintenance.${kind}.submitDelayed`)
              : t(`maintenance.${kind}.submitNow`)}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
