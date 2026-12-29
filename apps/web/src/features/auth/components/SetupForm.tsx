import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { ArrowRight, UserRound } from 'lucide-react';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type SetupRootRequestDto,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@aegis/api-contracts';
import { Button, Input, Notice, PasswordInput } from '@aegis/ui';
import {
  notifyApiError,
  notifySuccess,
  resolveApiErrorMessage,
  useEditableForm,
} from '@aegis/web/core';

import { PasswordStrengthBar } from '../../../components/forms/PasswordStrengthBar';
import { useAuth } from '../auth.context';
import { validateSetupForm } from '../setup.schema';

const SESSION_ENDED_CODES: readonly string[] = [
  'AUTH_SETUP_SESSION_EXPIRED',
  'AUTH_SETUP_ALREADY_COMPLETE',
];

export function SetupForm() {
  const { t } = useTranslation();
  const { logout, adoptSession } = useAuth();
  const router = useRouter();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [alertMessage, setAlertMessage] = useState<string | null>(null);

  const usernameRef = useRef<HTMLInputElement | null>(null);
  const submitRef = useRef<HTMLButtonElement | null>(null);
  const inFlightRef = useRef(false);

  const mutation = useMutation({
    mutationFn: (dto: SetupRootRequestDto) => apiClient.setup.setupRoot(dto),
  });

  const { registerForm, errors, handleSubmit, reportServerErrors, releaseUnsavedChanges } =
    useEditableForm({
      values: { username, password, confirmPassword },
      baseline: null,
      validate: validateSetupForm,
      isPending: mutation.isPending,
    });

  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  useEffect(() => {
    if (alertMessage && !mutation.isPending) {
      submitRef.current?.focus();
    }
  }, [alertMessage, mutation.isPending]);

  const leaveToSignIn = async () => {
    await logout();
    await router.invalidate();
    await navigate({ to: '/sign-in', replace: true });
  };

  const submitValidForm = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setAlertMessage(null);
    mutation.mutate(
      { username, password, confirmPassword },
      {
        onSuccess: async response => {
          releaseUnsavedChanges();
          adoptSession(response);
          notifySuccess('ROOT_ACCOUNT_CREATED');
          await router.invalidate();
          await navigate({ to: '/dashboard', replace: true });
        },
        onError: (err: unknown) => {
          // A fetch failure carries the browser's text ("Failed to fetch"); show a readable one.
          const reported = err instanceof ApiError ? err : null;
          const failureTitle = t('auth.setup.failureTitle');
          const fallback = reported
            ? t('auth.setup.unexpectedDescription')
            : t('auth.setup.networkDescription');
          if (!reportServerErrors(err)) notifyApiError(reported, failureTitle, fallback);
          if (
            reported &&
            (reported.status === 401 ||
              (reported.errorCode && SESSION_ENDED_CODES.includes(reported.errorCode)))
          ) {
            void leaveToSignIn();
            return;
          }
          if (!reported?.fieldErrors || Object.keys(reported.fieldErrors).length === 0) {
            setAlertMessage(resolveApiErrorMessage(reported, failureTitle, fallback).description);
          }
        },
        onSettled: () => {
          inFlightRef.current = false;
        },
      },
    );
  };

  const disabled = mutation.isPending;

  return (
    <div className="flex-1 p-5 sm:p-8 lg:p-10 xl:py-12 xl:px-18 flex flex-col justify-center bg-[var(--color-surface)]">
      <div className="space-y-6">
        <div className="space-y-2">
          <span className="text-micro font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
            {t('auth.setup.eyebrow')}
          </span>
          <h2
            id="setup-heading"
            // eslint-disable-next-line aegis/no-arbitrary-value -- 28 px heading, no equal token (D3)
            className="text-2xl sm:text-[28px] font-normal text-[var(--color-text-main)] tracking-tight"
          >
            {t('auth.setup.title')}
          </h2>
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- line height, no token */}
          <p className="text-xs text-[var(--color-text-muted)] leading-[1.6]">
            {t('auth.setup.subtitle')}
          </p>
        </div>

        <Notice variant="info">{t('auth.setup.notice')}</Notice>

        <form
          ref={registerForm}
          aria-labelledby="setup-heading"
          onSubmit={e => handleSubmit(e, submitValidForm)}
          className="space-y-4"
          noValidate
        >
          {alertMessage && (
            <div
              role="alert"
              className="p-3 text-xs rounded-lg border border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-light)] text-[var(--color-status-danger)] font-medium wrap-anywhere"
            >
              {alertMessage}
            </div>
          )}

          <div className="space-y-1.5">
            <Input
              ref={usernameRef}
              label={t('auth.setup.usernameLabel')}
              id="setup-username"
              name="username"
              leftIcon={UserRound}
              type="text"
              placeholder={t('auth.setup.usernamePlaceholder')}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby="setup-username-hint"
              value={username}
              error={errors.username}
              disabled={disabled}
              onChange={e => {
                setUsername(e.target.value);
              }}
            />
            <p id="setup-username-hint" className="text-caption text-[var(--color-text-muted)]">
              {t('auth.setup.usernameHint', { min: USERNAME_MIN_LENGTH, max: USERNAME_MAX_LENGTH })}
            </p>
          </div>

          <div className="space-y-1.5">
            <PasswordInput
              label={t('auth.setup.passwordLabel')}
              id="setup-password"
              placeholder={t('auth.setup.passwordPlaceholder')}
              autoComplete="new-password"
              aria-describedby="setup-password-hint"
              value={password}
              error={errors.password}
              disabled={disabled}
              onChange={e => {
                setPassword(e.target.value);
              }}
            />
            <p id="setup-password-hint" className="text-caption text-[var(--color-text-muted)]">
              {t('auth.setup.passwordHint', { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
            </p>
            <PasswordStrengthBar password={password} />
          </div>

          <PasswordInput
            label={t('auth.setup.confirmLabel')}
            id="setup-confirm-password"
            placeholder={t('auth.setup.confirmPlaceholder')}
            autoComplete="new-password"
            value={confirmPassword}
            error={errors.confirmPassword}
            disabled={disabled}
            onChange={e => {
              setConfirmPassword(e.target.value);
            }}
          />

          <Button
            ref={submitRef}
            type="submit"
            variant="primary"
            rightIcon={ArrowRight}
            isLoading={disabled}
            fullWidth
            className="mt-1"
          >
            {t('auth.setup.submit')}
          </Button>
          <Button type="button" variant="ghost" fullWidth onClick={() => void leaveToSignIn()}>
            {t('auth.setup.signOut')}
          </Button>
        </form>

        <div className="pt-4 border-t border-[var(--color-border-subtle)]">
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- line height, no token */}
          <p className="text-caption text-[var(--color-text-muted)] leading-[1.65]">
            {t('auth.setup.expiredHint')}
          </p>
        </div>
      </div>
    </div>
  );
}
