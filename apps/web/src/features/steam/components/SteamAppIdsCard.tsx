import { useTranslation } from 'react-i18next';

import type { SteamSettingsDto } from '@aegis/api-contracts';
import { Button, Card, Input, PasswordInput, Select, Toggle } from '@aegis/ui';

import type { SteamSettingsFormState } from '../hooks/useSteamSettingsForm';
import { APP_ID_OPTIONS } from '../steam-settings.utils';

interface SteamAppIdsCardProps {
  settings: SteamSettingsDto;
  form: SteamSettingsFormState;
}

export function SteamAppIdsCard({ settings, form }: SteamAppIdsCardProps) {
  const { t } = useTranslation();
  const { values, fieldErrors, setField } = form;

  return (
    <Card title={t('steam.appIds.title')} subtitle={t('steam.appIds.subtitle')}>
      <div className="space-y-4 pt-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label={t('steam.appIds.gameServerLabel')}
            options={APP_ID_OPTIONS}
            value={String(values.gameServerAppId)}
            onChange={val => {
              setField('gameServerAppId', Number(val));
            }}
          />

          <Input
            label={t('steam.appIds.workshopLabel')}
            type="number"
            placeholder="221100"
            value={values.workshopAppId}
            error={fieldErrors.workshopAppId}
            onChange={e => {
              setField('workshopAppId', Number(e.target.value));
            }}
          />
        </div>

        <div className="pt-2 border-t border-[var(--color-border)]">
          <Toggle
            label={t('steam.appIds.customBranch')}
            description={t('steam.appIds.customBranchHint')}
            checked={values.useCustomBranch}
            onChange={e => {
              form.toggleCustomBranch(e.target.checked);
            }}
          />
        </div>

        {values.useCustomBranch && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <Input
              label={t('steam.appIds.branchLabel')}
              placeholder="public"
              value={values.branch}
              error={fieldErrors.branch}
              onChange={e => {
                setField('branch', e.target.value);
              }}
            />

            {settings.hasBranchPassword && !values.isChangingBranchPassword ? (
              <div className="p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-hover)] flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-[var(--color-text-muted)]">
                    {t('steam.appIds.branchPassword')}
                  </div>
                  <div className="text-xs font-mono text-[var(--color-text-main)]">••••••••</div>
                </div>
                <Button variant="ghost" onClick={form.startBranchPasswordChange}>
                  {t('steam.appIds.change')}
                </Button>
              </div>
            ) : (
              <div className="space-y-1">
                <PasswordInput
                  label={t('steam.appIds.branchPasswordOptional')}
                  placeholder={t('steam.appIds.branchPasswordPlaceholder')}
                  value={values.branchPassword}
                  error={fieldErrors.branchPassword}
                  onChange={e => {
                    setField('branchPassword', e.target.value);
                  }}
                />
                {settings.hasBranchPassword && (
                  <div className="flex justify-end">
                    <Button variant="ghost" onClick={form.cancelBranchPasswordChange}>
                      {t('steam.appIds.keepExisting')}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
