import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Check, Globe, Languages, Mail, Shield, User } from 'lucide-react';
import { z } from 'zod';

import type { AppLocale, UserProfileDto } from '@aegis/api-contracts';
import { Card, Input, Select, type SelectOption, Tag, Toggle } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';
import {
  applyLanguage,
  i18n,
  notifyApiError,
  notifySuccess,
  resolveLanguage,
  type TranslationCatalog,
  useEditableForm,
} from '@aegis/web/core';

import { useUpdateProfileMutation } from '../api/profile.mutations';

const emailSchema = z.string().email();

// Each language is named in its own language, never translated.
const LANGUAGE_OPTIONS: SelectOption<AppLocale>[] = [
  { value: 'en-US', label: 'English' },
  { value: 'uk-UA', label: 'Українська' },
];

type TimezoneLabelKey = keyof TranslationCatalog['profile']['identity']['timezones'];

const COMMON_TIMEZONES: { value: string; labelKey: TimezoneLabelKey }[] = [
  { value: 'UTC', labelKey: 'utc' },
  { value: 'Europe/London', labelKey: 'london' },
  { value: 'Europe/Berlin', labelKey: 'berlin' },
  { value: 'Europe/Paris', labelKey: 'paris' },
  { value: 'Europe/Kyiv', labelKey: 'kyiv' },
  { value: 'America/New_York', labelKey: 'newYork' },
  { value: 'America/Chicago', labelKey: 'chicago' },
  { value: 'America/Denver', labelKey: 'denver' },
  { value: 'America/Los_Angeles', labelKey: 'losAngeles' },
  { value: 'America/Sao_Paulo', labelKey: 'saoPaulo' },
  { value: 'Asia/Dubai', labelKey: 'dubai' },
  { value: 'Asia/Singapore', labelKey: 'singapore' },
  { value: 'Asia/Tokyo', labelKey: 'tokyo' },
  { value: 'Australia/Sydney', labelKey: 'sydney' },
  { value: 'Pacific/Auckland', labelKey: 'auckland' },
];

interface IdentityValues extends Record<string, unknown> {
  displayName: string;
  email: string;
  timezone: string;
  timeFormat: '12h' | '24h';
  locale: AppLocale;
}

// D3: the language is sent only once the operator has picked one, so an unrelated save does not pin
// the browser language.
function toProfilePayload(values: IdentityValues, sendLocale = true) {
  return {
    displayName: values.displayName.trim() || null,
    email: values.email.trim() || null,
    timezone: values.timezone,
    timeFormat: values.timeFormat,
    locale: sendLocale ? values.locale : undefined,
  };
}

function validateIdentity(values: IdentityValues): Partial<Record<'email', string>> {
  const email = values.email.trim();
  return email && !emailSchema.safeParse(email).success
    ? { email: i18n.t('profile.validation.invalidEmail') }
    : {};
}

export interface ProfileIdentityCardProps {
  profile?: UserProfileDto;
  isLoading?: boolean;
}

export function ProfileIdentityCard({ profile, isLoading }: ProfileIdentityCardProps) {
  const { t } = useTranslation();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const [timezone, setTimezone] = useState(profile?.timezone ?? 'UTC');
  const [timeFormat, setTimeFormat] = useState<'12h' | '24h'>(profile?.timeFormat ?? '24h');
  const baselineLocale = resolveLanguage({ profile: profile?.locale, stored: i18n.language });
  const [locale, setLocale] = useState<AppLocale>(baselineLocale);

  const updateProfileMutation = useUpdateProfileMutation();
  const inFlightRef = useRef(false);

  const {
    registerForm,
    hasChanges,
    errors: fieldErrors,
    handleSubmit,
    reportServerErrors,
    markSaved,
  } = useEditableForm({
    values: { displayName, email, timezone, timeFormat, locale },
    baseline: {
      displayName: profile?.displayName ?? '',
      email: profile?.email ?? '',
      timezone: profile?.timezone ?? 'UTC',
      timeFormat: profile?.timeFormat ?? '24h',
      locale: baselineLocale,
    },
    toPayload: toProfilePayload,
    validate: validateIdentity,
    isPending: updateProfileMutation.isPending,
  });

  const timezoneOptions: SelectOption<string>[] = (() => {
    const opts = COMMON_TIMEZONES.map(tz => ({
      value: tz.value,
      label: t(`profile.identity.timezones.${tz.labelKey}`),
    }));
    if (timezone && !opts.some(o => o.value === timezone)) {
      opts.unshift({ value: timezone, label: timezone });
    }
    return opts;
  })();

  const submitValidForm = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    const values = { displayName, email, timezone, timeFormat, locale };
    const sendLocale = Boolean(profile?.locale) || locale !== baselineLocale;
    updateProfileMutation.mutate(toProfilePayload(values, sendLocale), {
      onSuccess: () => {
        markSaved();
        if (sendLocale) void applyLanguage(values.locale);
        notifySuccess('PROFILE_UPDATED');
      },
      onError: (err: unknown) => {
        if (!reportServerErrors(err)) notifyApiError(err, t('profile.identity.updateFailed'));
      },
      onSettled: () => {
        inFlightRef.current = false;
      },
    });
  };

  const roleColor = 'danger' as const;

  return (
    <Card title={t('profile.identity.title')} subtitle={t('profile.identity.subtitle')}>
      <form
        ref={registerForm}
        noValidate
        onSubmit={e => handleSubmit(e, submitValidForm)}
        className="space-y-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <span className="block text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wider mb-2">
              {t('profile.identity.handleLabel')}
            </span>
            <div className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]">
              <User className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" />
              <span className="font-mono text-sm font-semibold text-[var(--color-text-main)] truncate">
                {profile?.username ?? '—'}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {t('profile.identity.handleHint')}
            </p>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wider mb-2">
              {t('profile.identity.roleLabel')}
            </span>
            <div className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]">
              <Shield className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" />
              <Tag color={roleColor} variant="subtle">
                {(profile?.role ?? 'admin').toUpperCase()}
              </Tag>
            </div>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {t('profile.identity.roleHint')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Input
              id="operator-display-name"
              label={t('profile.identity.displayNameLabel')}
              placeholder={t('profile.identity.displayNamePlaceholder')}
              value={displayName}
              error={fieldErrors.displayName}
              onChange={e => {
                setDisplayName(e.target.value);
              }}
              disabled={isLoading || updateProfileMutation.isPending}
              leftIcon={User}
            />
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {t('profile.identity.displayNameHint')}
            </p>
          </div>

          <div>
            <Input
              id="operator-email"
              type="email"
              label={t('profile.identity.emailLabel')}
              placeholder="operator@dayz-node.local"
              value={email}
              onChange={e => {
                setEmail(e.target.value);
              }}
              error={fieldErrors.email}
              disabled={isLoading || updateProfileMutation.isPending}
              leftIcon={Mail}
            />
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {t('profile.identity.emailHint')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div>
            <Select
              id="operator-timezone"
              label={t('profile.identity.timezoneLabel')}
              options={timezoneOptions}
              value={timezone}
              error={fieldErrors.timezone}
              onChange={val => {
                if (val) {
                  setTimezone(val);
                }
              }}
              disabled={isLoading || updateProfileMutation.isPending}
              leftIcon={Globe}
              helperText={t('profile.identity.timezoneHint')}
            />
          </div>

          <div className="flex flex-col justify-center pt-2">
            <Toggle
              id="operator-time-format-toggle"
              label={t('profile.identity.timeFormatLabel')}
              description={t('profile.identity.timeFormatDescription')}
              checked={timeFormat === '24h'}
              onChange={e => setTimeFormat(e.target.checked ? '24h' : '12h')}
              disabled={isLoading || updateProfileMutation.isPending}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Select
            id="operator-locale"
            label={t('profile.identity.languageLabel')}
            options={LANGUAGE_OPTIONS}
            value={locale}
            error={fieldErrors.locale}
            onChange={val => {
              if (val) setLocale(val);
            }}
            disabled={isLoading || updateProfileMutation.isPending}
            leftIcon={Languages}
          />
        </div>

        <div className="flex justify-end pt-4 border-t border-[var(--color-border-subtle)]">
          <SaveButton
            type="submit"
            hasChanges={hasChanges && !isLoading}
            isPending={updateProfileMutation.isPending}
            leftIcon={Check}
          >
            {t('profile.identity.save')}
          </SaveButton>
        </div>
      </form>
    </Card>
  );
}
