import { useTranslation } from 'react-i18next';

import { Card, Input, PasswordInput } from '@aegis/ui';

import { PasswordStrengthBar } from '../../../components/forms/PasswordStrengthBar';
import type { SetServerSettingsField } from '../hooks/useServerSettingsForm';
import type { ServerSettingsValues } from '../server-settings.utils';

interface NetworkRconCardProps {
  values: ServerSettingsValues;
  savedRconPassword: string;
  errors: Partial<Record<string, string>>;
  isServerLocked: boolean;
  setField: SetServerSettingsField;
}

export function NetworkRconCard({
  values,
  savedRconPassword,
  errors,
  isServerLocked,
  setField,
}: NetworkRconCardProps) {
  const { t } = useTranslation();
  return (
    <Card title={t('serverSettings.network.title')} subtitle={t('serverSettings.network.subtitle')}>
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Input
            label={t('serverSettings.network.gamePort')}
            type="number"
            value={values.gamePort}
            disabled={isServerLocked}
            error={errors.gamePort}
            onChange={e => {
              setField('gamePort', Number(e.target.value));
            }}
          />
          <Input
            label={t('serverSettings.network.rconPort')}
            type="number"
            value={values.rconPort}
            disabled={isServerLocked}
            error={errors.rconPort}
            onChange={e => {
              setField('rconPort', Number(e.target.value));
            }}
          />
          <Input
            label={t('serverSettings.network.rconIp')}
            type="text"
            placeholder="127.0.0.1"
            value={values.rconIp}
            disabled={isServerLocked}
            error={errors.rconIp}
            onChange={e => {
              setField('rconIp', e.target.value);
            }}
          />
          <div>
            <PasswordInput
              id="server-rcon-password"
              label={t('serverSettings.network.rconPassword')}
              placeholder={t('serverSettings.network.passwordPlaceholder')}
              value={values.rconPassword}
              disabled={isServerLocked}
              error={errors.rconPassword}
              onChange={e => {
                setField('rconPassword', e.target.value);
              }}
            />
            {values.rconPassword !== savedRconPassword && (
              <PasswordStrengthBar password={values.rconPassword} />
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <Input
            label={t('serverSettings.network.publicAddress')}
            type="text"
            placeholder="203.0.113.10"
            containerClassName="sm:max-w-sm"
            value={values.publicAddress}
            error={errors.publicAddress}
            onChange={e => {
              setField('publicAddress', e.target.value);
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">
            {t('serverSettings.network.publicAddressHint')}
          </p>
        </div>
        {isServerLocked && (
          <p className="text-xs text-[var(--color-text-muted)] italic">
            {t('serverSettings.network.lockedHint')}
          </p>
        )}
      </div>
    </Card>
  );
}
