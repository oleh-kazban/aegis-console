import { type ReactNode, type RefObject } from 'react';

import { Button } from '../button';
import { useUiMessages } from '../messages';
import { Modal } from '../modal';

import type { ConfirmationVariant } from './Confirmation.types';
import { VariantIcon } from './VariantIcon';

export interface ConfirmDialogShellProps {
  title: string;
  description?: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  variant: ConfirmationVariant;
  /** Seconds left on the lockout countdown; the confirm label shows it while above zero. */
  remainingTime: number;
  isLoading: boolean;
  /** Extra reason to keep Confirm disabled, besides the countdown and loading. */
  isConfirmDisabled?: boolean;
  /** Attached to the Cancel button and focused on open. */
  cancelRef: RefObject<HTMLButtonElement | null>;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}

/** Shared alert dialog for Confirmation and KeywordConfirmation. Nothing closes in the kit. */
export function ConfirmDialogShell({
  title,
  description,
  cancelLabel,
  confirmLabel,
  variant,
  remainingTime,
  isLoading,
  isConfirmDisabled = false,
  cancelRef,
  onCancel,
  onConfirm,
  children,
}: ConfirmDialogShellProps) {
  const messages = useUiMessages();
  return (
    <Modal
      role="alertdialog"
      size="sm"
      title={title}
      description={description}
      icon={<VariantIcon variant={variant} />}
      isBusy={isLoading}
      initialFocusRef={cancelRef}
      onClose={onCancel}
      footer={
        <>
          <Button ref={cancelRef} variant="secondary" disabled={isLoading} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant="primary"
            destructive={variant === 'danger' || variant === 'warning'}
            isLoading={isLoading}
            disabled={remainingTime > 0 || isLoading || isConfirmDisabled}
            onClick={onConfirm}
          >
            {remainingTime > 0
              ? messages.confirmation.countdown({ label: confirmLabel, seconds: remainingTime })
              : confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
