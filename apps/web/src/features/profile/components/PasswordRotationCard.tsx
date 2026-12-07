import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { KeyRound, ShieldAlert } from 'lucide-react';

import { createPasswordSchema } from '@aegis/api-contracts';
import { Card, Notice, PasswordInput } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';
import { i18n, notifyApiError, notifySuccess, useEditableForm } from '@aegis/web/core';

import { translateCredentialMessage } from '../../auth';
import { useChangePasswordMutation } from '../api/profile.mutations';

import { PasswordStrengthBar } from './PasswordStrengthBar';

type PasswordField = 'currentPassword' | 'newPassword' | 'confirmPassword';

function validateNewPassword(password: string): string | undefined {
  return translateCredentialMessage(
    createPasswordSchema('New password').safeParse(password).error?.issues[0]?.message,
  );
}

type PasswordValues = Record<PasswordField, string>;

const EMPTY_PASSWORD_VALUES: PasswordValues = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
};

function validatePasswordForm({
  currentPassword,
  newPassword,
  confirmPassword,
}: PasswordValues): Partial<Record<PasswordField, string>> {
  const errors: Partial<Record<PasswordField, string>> = {};
  if (!currentPassword) {
    errors.currentPassword = i18n.t('profile.validation.currentPasswordRequired');
  }
  const newPasswordError = validateNewPassword(newPassword);
  if (newPasswordError) {
    errors.newPassword = newPasswordError;
  } else if (newPassword !== confirmPassword) {
    errors.confirmPassword = i18n.t('profile.validation.passwordsDoNotMatch');
  }
  return errors;
}

export function PasswordRotationCard() {
  const { t } = useTranslation();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const changePasswordMutation = useChangePasswordMutation();
  const inFlightRef = useRef(false);

  const {
    registerForm,
    hasChanges,
    errors: fieldErrors,
    handleSubmit,
    reportServerErrors,
    markSaved,
  } = useEditableForm({
    values: { currentPassword, newPassword, confirmPassword },
    baseline: EMPTY_PASSWORD_VALUES,
    validate: validatePasswordForm,
    isPending: changePasswordMutation.isPending,
  });

  const confirmMismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;

  const submitValidForm = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    changePasswordMutation.mutate(
      {
        currentPassword,
        newPassword,
        confirmPassword,
      },
      {
        onSuccess: () => {
          setCurrentPassword('');
          setNewPassword('');
          setConfirmPassword('');
          markSaved();
          notifySuccess('PASSWORD_ROTATED');
        },
        onError: (err: unknown) => {
          if (!reportServerErrors(err)) notifyApiError(err, t('profile.password.failed'));
        },
        onSettled: () => {
          inFlightRef.current = false;
        },
      },
    );
  };

  return (
    <Card title={t('profile.password.title')} subtitle={t('profile.password.subtitle')}>
      <form
        ref={registerForm}
        noValidate
        onSubmit={e => handleSubmit(e, submitValidForm)}
        className="space-y-6"
      >
        <Notice variant="warning" title={t('profile.password.noticeTitle')} icon={ShieldAlert}>
          {t('profile.password.noticeText')}
        </Notice>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
          <PasswordInput
            id="current-password-input"
            label={t('profile.password.currentLabel')}
            placeholder="••••••••••••"
            value={currentPassword}
            error={fieldErrors.currentPassword}
            onChange={e => {
              setCurrentPassword(e.target.value);
            }}
            disabled={changePasswordMutation.isPending}
            required
          />

          <div>
            <PasswordInput
              id="new-password-input"
              label={t('profile.password.newLabel')}
              placeholder="••••••••••••"
              value={newPassword}
              error={fieldErrors.newPassword}
              onChange={e => {
                setNewPassword(e.target.value);
              }}
              disabled={changePasswordMutation.isPending}
              required
            />
            <PasswordStrengthBar password={newPassword} />
          </div>

          <PasswordInput
            id="confirm-password-input"
            label={t('profile.password.confirmLabel')}
            placeholder="••••••••••••"
            value={confirmPassword}
            error={
              fieldErrors.confirmPassword ??
              (confirmMismatch ? t('profile.password.mismatch') : undefined)
            }
            onChange={e => {
              setConfirmPassword(e.target.value);
            }}
            disabled={changePasswordMutation.isPending}
            required
          />
        </div>

        <div className="flex justify-end pt-4 border-t border-[var(--color-border-subtle)]">
          <SaveButton
            type="submit"
            hasChanges={hasChanges}
            isPending={changePasswordMutation.isPending}
            leftIcon={KeyRound}
          >
            {t('profile.password.submit')}
          </SaveButton>
        </div>
      </form>
    </Card>
  );
}
