import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useNavigate, useRouter } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';

import { createPasswordSchema } from '@aegis/api-contracts';
import { Button, PasswordInput } from '@aegis/ui';
import {
  i18n,
  notifyApiError,
  notifySuccess,
  useChangePasswordMutation,
  useEditableForm,
} from '@aegis/web/core';

// Direct path: the components barrel reaches this feature through the header.
import { PasswordStrengthBar } from '../../../components/forms/PasswordStrengthBar';
import { useAuth } from '../auth.context';
import { translateCredentialMessage } from '../credential-messages';

type Values = Record<'currentPassword' | 'newPassword' | 'confirmPassword', string>;

function validate({ currentPassword, newPassword, confirmPassword }: Values): Partial<Values> {
  const errors: Partial<Values> = {};
  if (!currentPassword) errors.currentPassword = i18n.t('auth.changePassword.currentRequired');
  const rule = createPasswordSchema('New password').safeParse(newPassword).error?.issues[0];
  if (rule) errors.newPassword = translateCredentialMessage(rule.message);
  else if (newPassword === currentPassword) {
    errors.newPassword = i18n.t('auth.changePassword.unchanged');
  } else if (newPassword !== confirmPassword) {
    errors.confirmPassword = i18n.t('auth.validation.passwordsDoNotMatch');
  }
  return errors;
}

export function TemporaryPasswordForm() {
  const { t } = useTranslation();
  const { logout, updateUser } = useAuth();
  const router = useRouter();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const currentRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);
  const mutation = useChangePasswordMutation();

  const { registerForm, errors, handleSubmit, reportServerErrors, releaseUnsavedChanges } =
    useEditableForm({
      values: { currentPassword, newPassword, confirmPassword },
      baseline: null,
      validate,
      isPending: mutation.isPending,
    });

  useEffect(() => {
    currentRef.current?.focus();
  }, []);

  const leaveToSignIn = async () => {
    releaseUnsavedChanges();
    await logout();
    await router.invalidate();
    await navigate({ to: '/sign-in', replace: true });
  };

  const submitValidForm = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    mutation.mutate(
      { currentPassword, newPassword, confirmPassword },
      {
        onSuccess: () => {
          releaseUnsavedChanges();
          notifySuccess('PASSWORD_ROTATED');
          // The router reads the flag and moves on to the dashboard.
          updateUser?.({ mustChangePassword: false });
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
    <div className="flex-1 p-5 sm:p-8 lg:p-10 xl:py-12 xl:px-18 flex flex-col justify-center bg-[var(--color-surface)]">
      <div className="space-y-6">
        <div className="space-y-2">
          <span className="text-micro font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
            {t('auth.changePassword.eyebrow')}
          </span>
          <h2
            id="change-password-heading"
            // eslint-disable-next-line aegis/no-arbitrary-value -- 28 px heading, no equal token (D3)
            className="text-2xl sm:text-[28px] font-normal text-[var(--color-text-main)] tracking-tight"
          >
            {t('auth.changePassword.title')}
          </h2>
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- line height, no token */}
          <p className="text-xs text-[var(--color-text-muted)] leading-[1.6]">
            {t('auth.changePassword.subtitle')}
          </p>
        </div>

        <form
          ref={registerForm}
          aria-labelledby="change-password-heading"
          onSubmit={e => handleSubmit(e, submitValidForm)}
          className="space-y-4"
          noValidate
        >
          <PasswordInput
            ref={currentRef}
            id="temporary-password"
            label={t('auth.changePassword.currentLabel')}
            autoComplete="current-password"
            value={currentPassword}
            error={errors.currentPassword}
            disabled={mutation.isPending}
            onChange={e => setCurrentPassword(e.target.value)}
          />
          <div>
            <PasswordInput
              id="own-password"
              label={t('auth.changePassword.newLabel')}
              autoComplete="new-password"
              value={newPassword}
              error={errors.newPassword}
              disabled={mutation.isPending}
              onChange={e => setNewPassword(e.target.value)}
            />
            <PasswordStrengthBar password={newPassword} />
          </div>
          <PasswordInput
            id="own-password-confirm"
            label={t('auth.changePassword.confirmLabel')}
            autoComplete="new-password"
            value={confirmPassword}
            error={errors.confirmPassword}
            disabled={mutation.isPending}
            onChange={e => setConfirmPassword(e.target.value)}
          />

          <Button
            type="submit"
            variant="primary"
            rightIcon={ArrowRight}
            isLoading={mutation.isPending}
            fullWidth
            className="mt-1"
          >
            {t('auth.changePassword.submit')}
          </Button>
          <Button type="button" variant="ghost" fullWidth onClick={() => void leaveToSignIn()}>
            {t('shell.userProfile.signOut')}
          </Button>
        </form>
      </div>
    </div>
  );
}
