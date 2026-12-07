import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { Input } from '../input';
import { useUiMessages } from '../messages';

import { ConfirmDialogShell } from './ConfirmDialogShell';
import type { KeywordConfirmationProps } from './KeywordConfirmation.types';
import { useCountdownTimer } from './useCountdownTimer';

export type { KeywordConfirmationProps };

export function KeywordConfirmation({
  keyword,
  title,
  description,
  cancelLabel,
  confirmLabel,
  variant = 'danger',
  timerValue = 0,
  isLoading = false,
  onCancel,
  onConfirm,
}: KeywordConfirmationProps) {
  const messages = useUiMessages();
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const instructionId = useId();

  const { remainingTime } = useCountdownTimer(timerValue);

  const isInputDisabled = remainingTime > 0 || isLoading;
  const isKeywordValid = inputValue === keyword;
  const isConfirmDisabled = remainingTime > 0 || !isKeywordValid || isLoading;

  useEffect(() => {
    if (remainingTime === 0 && !isLoading) {
      inputRef.current?.focus();
    }
  }, [remainingTime, isLoading]);

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!isConfirmDisabled) {
        onConfirm();
      }
    }
  };

  return (
    <ConfirmDialogShell
      title={title}
      description={description}
      cancelLabel={cancelLabel ?? messages.confirmation.cancel}
      confirmLabel={confirmLabel ?? messages.confirmation.confirm}
      variant={variant}
      remainingTime={remainingTime}
      isLoading={isLoading}
      isConfirmDisabled={!isKeywordValid}
      cancelRef={cancelRef}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <div className="space-y-1.5">
        <Input
          ref={inputRef}
          label={messages.confirmation.keywordLabel}
          value={inputValue}
          onChange={event => setInputValue(event.target.value)}
          onKeyDown={handleInputKeyDown}
          disabled={isInputDisabled}
          placeholder={keyword}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={instructionId}
        />
        <p id={instructionId} className="text-xs text-[var(--color-text-muted)]">
          {messages.confirmation.keywordHint({ keyword })}
        </p>
      </div>
    </ConfirmDialogShell>
  );
}
