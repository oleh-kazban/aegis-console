import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { ArrowRight, UserRound } from 'lucide-react';

import { Button, Checkbox, Input, PasswordInput } from '@aegis/ui';
import { notifyApiError, resolveApiErrorMessage } from '@aegis/web/core';

import { useAuth } from '../auth.context';
import { type SignInFormValues, signInSchema } from '../signIn.schema';

export function SignInForm() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const router = useRouter();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { redirect?: string };

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignInFormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: {
      usernameOrEmail: '',
      password: '',
      rememberMe: false,
    },
  });

  const onSubmit = async (values: SignInFormValues) => {
    try {
      await login(values);
      await router.invalidate();
      const targetUrl =
        typeof search?.redirect === 'string' &&
        search.redirect.startsWith('/') &&
        !search.redirect.startsWith('//')
          ? search.redirect
          : '/dashboard';
      await navigate({ to: targetUrl });
    } catch (err) {
      const failedTitle = t('auth.signIn.failedTitle');
      const failedDescription = t('auth.signIn.failedDescription');
      const resolved = resolveApiErrorMessage(err, failedTitle, failedDescription);
      notifyApiError(err, failedTitle, failedDescription);
      setError('root', { message: resolved.description });
    }
  };

  return (
    <div className="flex-1 p-5 sm:p-8 lg:p-10 xl:py-12 xl:px-18 flex flex-col justify-center bg-[var(--color-surface)]">
      <div className="space-y-6">
        {/* Heading */}
        <div className="space-y-2">
          <span className="text-micro font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
            {t('auth.signIn.eyebrow')}
          </span>
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- 28 px heading, no equal token (D3) */}
          <h2 className="text-2xl sm:text-[28px] font-normal text-[var(--color-text-main)] tracking-tight">
            {t('auth.signIn.title')}
          </h2>
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- line height, no token */}
          <p className="text-xs text-[var(--color-text-muted)] leading-[1.6]">
            {t('auth.signIn.subtitle')}
          </p>
        </div>

        {/* Form Controls */}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {errors.root?.message && (
            <div
              role="alert"
              className="p-3 text-xs rounded-lg border border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-light)] text-[var(--color-status-danger)] font-medium"
            >
              {errors.root.message}
            </div>
          )}

          <Input
            label={t('auth.signIn.usernameLabel')}
            id="username"
            leftIcon={UserRound}
            type="text"
            placeholder={t('auth.signIn.usernamePlaceholder')}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            error={errors.usernameOrEmail?.message}
            {...register('usernameOrEmail')}
          />

          <PasswordInput
            label={t('auth.signIn.passwordLabel')}
            id="password"
            placeholder={t('auth.signIn.passwordPlaceholder')}
            autoComplete="current-password"
            error={errors.password?.message}
            {...register('password')}
          />

          {/* Remember Me */}
          <Checkbox
            label={t('auth.signIn.rememberMe')}
            containerClassName="pt-1"
            {...register('rememberMe')}
          />

          {/* Action Button */}
          <Button
            type="submit"
            variant="primary"
            rightIcon={ArrowRight}
            isLoading={isSubmitting}
            fullWidth
            className="mt-1"
          >
            {t('auth.signIn.submit')}
          </Button>
        </form>

        {/* Assistance Footer */}
        <div className="pt-4 border-t border-[var(--color-border-subtle)] space-y-1">
          <span className="text-caption font-medium text-[var(--color-text-secondary)] block">
            {t('auth.signIn.troubleTitle')}
          </span>
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- line height, no token */}
          <p className="text-caption text-[var(--color-text-muted)] leading-[1.65]">
            {t('auth.signIn.troubleText')}
          </p>
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- line height, no token */}
          <p className="text-caption text-[var(--color-text-muted)] leading-[1.65]">
            {t('auth.signIn.firstStart')}
          </p>
        </div>
      </div>
    </div>
  );
}
