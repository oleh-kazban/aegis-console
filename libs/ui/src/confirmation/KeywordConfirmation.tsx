import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { X } from 'lucide-react';

import { Button } from '../button';
import { Input } from '../input';
import { useUiMessages } from '../messages';

import type { KeywordConfirmationProps } from './KeywordConfirmation.types';
import { useCountdownTimer } from './useCountdownTimer';
import { useDialogLifecycle } from './useDialogLifecycle';
import { VariantIcon } from './VariantIcon';

export type { KeywordConfirmationProps };

export function KeywordConfirmation({
  keyword,
  title,
  description,
  cancelLabel = 'Cancel',
  confirmLabel = 'Confirm',
  variant = 'danger',
  timerValue = 0,
  isLoading = false,
  onCancel,
  onConfirm,
}: KeywordConfirmationProps) {
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const messages = useUiMessages();
  const cancelRef = useRef<HTMLButtonElement>(null);

  const { remainingTime } = useCountdownTimer(timerValue);
  const { dialogRef, closeDialog, handleClose, handleDialogClick, handleCancelEvent } =
    useDialogLifecycle({ isLoading, initialFocusRef: cancelRef, onCancel, onConfirm });

  const isInputDisabled = remainingTime > 0 || isLoading;
  const isKeywordValid = inputValue === keyword;
  const isConfirmDisabled = remainingTime > 0 || !isKeywordValid || isLoading;

  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (remainingTime === 0 && !isLoading) {
      inputRef.current?.focus();
    }
  }, [remainingTime, isLoading]);

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!isConfirmDisabled) {
        closeDialog('confirm');
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancelEvent}
      onClose={handleClose}
      onClick={handleDialogClick}
      className="m-auto w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-0 text-[var(--color-text-main)] shadow-[var(--shadow-card)] backdrop:bg-scrim backdrop:backdrop-blur-xs"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <VariantIcon variant={variant} />
            <div>
              <h2
                id={titleId}
                className="text-base font-semibold leading-tight text-[var(--color-text-main)]"
              >
                {title}
              </h2>
              {description && (
                <div
                  id={descriptionId}
                  className="mt-2 text-xs leading-relaxed text-[var(--color-text-muted)]"
                >
                  {description}
                </div>
              )}
            </div>
          </div>
          <Button
            variant="ghost"
            icon={X}
            aria-label={messages.confirmation.close}
            disabled={isLoading}
            onClick={() => closeDialog('cancel')}
          />
        </div>

        <div className="mt-4 space-y-1.5">
          <Input
            ref={inputRef}
            value={inputValue}
            onChange={event => setInputValue(event.target.value)}
            onKeyDown={handleInputKeyDown}
            disabled={isInputDisabled}
            placeholder={keyword}
            autoComplete="off"
            spellCheck={false}
          />
          <p className="text-xs text-[var(--color-text-muted)]">
            Type &quot;{keyword}&quot; to confirm this action.
          </p>
        </div>

        <div className="mt-6 flex justify-end gap-2.5">
          <Button
            ref={cancelRef}
            variant="secondary"
            disabled={isLoading}
            onClick={() => closeDialog('cancel')}
          >
            {cancelLabel}
          </Button>
          <Button
            variant="primary"
            destructive={variant === 'danger' || variant === 'warning'}
            isLoading={isLoading}
            disabled={isConfirmDisabled}
            onClick={() => closeDialog('confirm')}
          >
            {remainingTime > 0 ? `${confirmLabel} (${remainingTime}s)` : confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
