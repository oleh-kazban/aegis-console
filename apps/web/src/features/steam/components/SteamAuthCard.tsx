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
  const { values, fieldErrors, setField } = form;

  return (
    <Card
      title="Steam Authentication & Credential Vault"
      subtitle="Configure login mode and encrypted credentials (AES-256-GCM vault) for workshop synchronization"
    >
      <div className="space-y-4 pt-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Authentication Mode"
            options={AUTH_MODE_OPTIONS}
            value={values.authMode}
            onChange={val => {
              setField('authMode', val as 'anonymous' | 'account');
            }}
          />

          {values.authMode === 'account' && (
            <Input
              label="Steam Username"
              placeholder="e.g. dayz_server_operator"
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
                  Account Password Vault
                </span>
              </div>
              {settings.hasPassword && !values.isChangingPassword ? (
                <Tag variant="subtle" color="success">
                  Password Stored & Encrypted
                </Tag>
              ) : (
                <Tag variant="subtle" color="warning">
                  {settings.hasPassword ? 'Updating Password' : 'No Password Stored'}
                </Tag>
              )}
            </div>

            {settings.hasPassword && !values.isChangingPassword ? (
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-[var(--color-text-muted)] font-mono">
                  ••••••••••••••••
                </span>
                <Button variant="ghost" onClick={form.startPasswordChange}>
                  Change Password
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <PasswordInput
                  label="Steam Account Password"
                  placeholder="Enter Steam password"
                  value={values.steamPassword}
                  error={fieldErrors.steamPassword}
                  onChange={e => {
                    setField('steamPassword', e.target.value);
                  }}
                />
                {settings.hasPassword && (
                  <div className="flex justify-end">
                    <Button variant="ghost" onClick={form.cancelPasswordChange}>
                      Keep Existing Password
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
