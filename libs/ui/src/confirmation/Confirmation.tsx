import { useRef } from 'react';

import type { ConfirmationProps, ConfirmationVariant } from './Confirmation.types';
import { ConfirmDialogShell } from './ConfirmDialogShell';
import { useCountdownTimer } from './useCountdownTimer';

export type { ConfirmationProps, ConfirmationVariant };

export function Confirmation({
  title,
  description,
  cancelLabel = 'Cancel',
  confirmLabel = 'Confirm',
  variant = 'primary',
  timerValue = 0,
  isLoading = false,
  onCancel,
  onConfirm,
}: ConfirmationProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { remainingTime } = useCountdownTimer(timerValue);

  return (
    <ConfirmDialogShell
      title={title}
      description={description}
      cancelLabel={cancelLabel}
      confirmLabel={confirmLabel}
      variant={variant}
      remainingTime={remainingTime}
      isLoading={isLoading}
      cancelRef={cancelRef}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
