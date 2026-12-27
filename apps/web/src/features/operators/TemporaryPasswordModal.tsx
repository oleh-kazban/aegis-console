import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Check, Copy, KeyRound } from 'lucide-react';

import { Button, Input, Modal, Notice } from '@aegis/ui';

export function TemporaryPasswordModal({
  username,
  password,
  onClose,
}: {
  username: string;
  password: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copyRef = useRef<HTMLButtonElement | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const copy = () => {
    // navigator.clipboard is missing outside a secure context (plain HTTP on a LAN address).
    const write =
      navigator.clipboard?.writeText(password) ?? Promise.reject(new Error('no clipboard'));
    write.then(
      () => {
        setState('copied');
        clearTimeout(resetTimer.current);
        resetTimer.current = setTimeout(() => setState('idle'), 1800);
      },
      () => {
        setState('failed');
        inputRef.current?.focus();
        inputRef.current?.select();
      },
    );
  };

  return (
    <Modal
      title={t('operators.password.title', { username })}
      icon={<KeyRound className="w-5 h-5 text-[var(--color-primary)]" aria-hidden="true" />}
      size="sm"
      onClose={onClose}
      initialFocusRef={copyRef}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('operators.password.done')}
        </Button>
      }
    >
      <div className="space-y-4">
        <div id="temporary-password-warning">
          <Notice variant="warning">{t('operators.password.warning')}</Notice>
        </div>
        <Input
          ref={inputRef}
          label={t('operators.password.label')}
          className="font-mono"
          readOnly
          value={password}
          aria-describedby="temporary-password-warning"
          onFocus={e => e.target.select()}
        />
        <Button
          ref={copyRef}
          variant="secondary"
          leftIcon={state === 'copied' ? Check : Copy}
          onClick={copy}
        >
          {state === 'copied' ? t('shell.errorPage.copied') : t('shell.errorPage.copy')}
        </Button>
        <span role="status" className="sr-only">
          {state === 'copied' ? t('shell.errorPage.copied') : ''}
        </span>
        {state === 'failed' && (
          <p role="alert" className="text-xs text-[var(--color-status-danger)]">
            {t('operators.password.copyFailed')}
          </p>
        )}
      </div>
    </Modal>
  );
}
