import { useTranslation } from 'react-i18next';

import { Card, Input, Select, Toggle } from '@aegis/ui';
import { LANGUAGE_OPTIONS } from '@aegis/web/core';

import type { SetServerSettingsField } from '../hooks/useServerSettingsForm';
import type { ServerSettingsValues } from '../server-settings.utils';

interface GeneralInfoCardProps {
  values: ServerSettingsValues;
  errors: Partial<Record<string, string>>;
  isServerLocked: boolean;
  setField: SetServerSettingsField;
}

export function GeneralInfoCard({
  values,
  errors,
  isServerLocked,
  setField,
}: GeneralInfoCardProps) {
  const { t } = useTranslation();
  return (
    <Card title={t('serverSettings.general.title')} subtitle={t('serverSettings.general.subtitle')}>
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={t('serverSettings.general.nameLabel')}
            value={values.name}
            disabled={isServerLocked}
            error={errors.name}
            onChange={e => {
              setField('name', e.target.value);
            }}
          />
          <Input
            label={t('serverSettings.general.descriptionLabel')}
            placeholder={t('serverSettings.general.descriptionPlaceholder')}
            value={values.description}
            error={errors.description}
            onChange={e => {
              setField('description', e.target.value);
            }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            id="server-player-message-language"
            label={t('serverSettings.general.playerLanguageLabel')}
            helperText={t('serverSettings.general.playerLanguageHint')}
            options={LANGUAGE_OPTIONS}
            value={values.playerMessageLanguage}
            error={errors.playerMessageLanguage}
            onChange={val => {
              if (val) setField('playerMessageLanguage', val);
            }}
          />
        </div>

        <div className="pt-2">
          <Toggle
            checked={values.isDefault}
            onChange={e => setField('isDefault', e.target.checked)}
            label={t('serverSettings.general.defaultLabel')}
            description={t('serverSettings.general.defaultDescription')}
          />
        </div>
      </div>
    </Card>
  );
}
