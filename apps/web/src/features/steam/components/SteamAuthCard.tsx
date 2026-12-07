import { useTranslation } from 'react-i18next';

import { KeyRound } from 'lucide-react';

import type { SteamSettingsDto } from '@aegis/api-contracts';
import { Button, Card, Input, PasswordInput, Select, Tag } from '@aegis/ui';

import type { SteamSettingsFormState } from '../hooks/useSteamSettingsForm';
import { AUTH_MODE_OPTIONS } from '../steam-settings.utils';

import { SteamWebApiKeyVaultSection } from './SteamWebApiKeyVaultSection';

interface SteamAuthCardProps {
  settings: SteamSettingsDto;
  form: SteamSettingsFormState;
}

export function SteamAuthCard({ settings, form }: SteamAuthCardProps) {
  const { t } = useTranslation();
  const { values, fieldErrors, setField } = form;

  return (
    <Card title={t('steam.auth.title')} subtitle={t('steam.auth.subtitle')}>
      <div className="space-y-4 pt-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label={t('steam.auth.modeLabel')}
            options={AUTH_MODE_OPTIONS}
            value={values.authMode}
            onChange={val => {
              setField('authMode', val as 'anonymous' | 'account');
            }}
          />

          {values.authMode === 'account' && (
            <Input
              label={t('steam.auth.usernameLabel')}
              placeholder={t('steam.auth.usernamePlaceholder')}
              value={values.steamUsername}
              error={fieldErrors.steamUsername}
              onChange={e => {
                setField('steamUsername', e.target.value);
              }}
            />
          )}
        </div>

        {values.authMode === 'account' && (
          <div className="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-hover)] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--color-text-muted)]" />
                <span className="text-sm font-medium text-[var(--color-text-main)]">
                  {t('steam.auth.passwordVault')}
                </span>
              </div>
              {settings.hasPassword && !values.isChangingPassword ? (
                <Tag variant="subtle" color="success">
                  {t('steam.auth.passwordStored')}
                </Tag>
              ) : (
                <Tag variant="subtle" color="warning">
                  {settings.hasPassword
                    ? t('steam.auth.passwordUpdating')
                    : t('steam.auth.passwordMissing')}
                </Tag>
              )}
            </div>

            {settings.hasPassword && !values.isChangingPassword ? (
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-[var(--color-text-muted)] font-mono">
                  ••••••••••••••••
                </span>
                <Button variant="ghost" onClick={form.startPasswordChange}>
                  {t('steam.auth.changePassword')}
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <PasswordInput
                  label={t('steam.auth.passwordLabel')}
                  placeholder={t('steam.auth.passwordPlaceholder')}
                  value={values.steamPassword}
                  error={fieldErrors.steamPassword}
                  onChange={e => {
                    setField('steamPassword', e.target.value);
                  }}
                />
                {settings.hasPassword && (
                  <div className="flex justify-end">
                    <Button variant="ghost" onClick={form.cancelPasswordChange}>
                      {t('steam.auth.keepPassword')}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <SteamWebApiKeyVaultSection
          hasSteamWebApiKey={settings.hasSteamWebApiKey}
          isUpdatingApiKey={form.isUpdatingApiKey}
          clearApiKeyOnSave={values.clearApiKeyOnSave}
          steamWebApiKey={values.steamWebApiKey}
          error={fieldErrors.steamWebApiKey}
          onStartUpdate={form.startApiKeyUpdate}
          onCancelUpdate={form.cancelApiKeyUpdate}
          onMarkClear={form.markClearApiKey}
          onUndoClear={form.undoClearApiKey}
          onChangeKey={val => {
            setField('steamWebApiKey', val);
          }}
        />
      </div>
    </Card>
  );
}
