import { useTranslation } from 'react-i18next';

import type { SteamSettingsDto } from '@aegis/api-contracts';
import { Card, Input, ProgressBar } from '@aegis/ui';

import type { SteamSettingsFormState } from '../hooks/useSteamSettingsForm';
import { resolveStorageVariant } from '../steam-settings.utils';

function WorkshopCapacityBar({ storage }: { storage?: { totalBytes: number; freeBytes: number } }) {
  const { t } = useTranslation();
  if (!storage || storage.totalBytes <= 0) {
    return (
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        {t('steam.paths.capacityUnknown')}
      </p>
    );
  }

  const freeGb = storage.freeBytes / 1024 ** 3;
  const totalGb = storage.totalBytes / 1024 ** 3;
  const usedPercent = Math.min(
    100,
    Math.max(0, ((storage.totalBytes - storage.freeBytes) / storage.totalBytes) * 100),
  );
  const variant = resolveStorageVariant(storage.freeBytes);

  return (
    <div className="mt-2">
      <ProgressBar
        value={usedPercent}
        variant={variant}
        size="sm"
        showValue
        valueLabel={t('steam.paths.capacityValue', {
          free: freeGb.toFixed(1),
          total: totalGb.toFixed(1),
        })}
        aria-label={t('steam.paths.capacityLabel')}
      />
    </div>
  );
}

interface SteamStoragePathsCardProps {
  settings: SteamSettingsDto;
  form: SteamSettingsFormState;
}

export function SteamStoragePathsCard({ settings, form }: SteamStoragePathsCardProps) {
  const { t } = useTranslation();
  const { values, fieldErrors, setField } = form;

  return (
    <Card title={t('steam.paths.title')} subtitle={t('steam.paths.subtitle')}>
      <div className="space-y-4 pt-2">
        <div className="space-y-1">
          <Input
            label={t('steam.paths.steamCmdLabel')}
            placeholder={t('steam.paths.steamCmdPlaceholder')}
            value={values.steamCmdPath}
            error={fieldErrors.steamCmdPath}
            onChange={e => {
              setField('steamCmdPath', e.target.value);
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">{t('steam.paths.steamCmdHint')}</p>
        </div>

        <div className="space-y-1">
          <Input
            label={t('steam.paths.workshopLabel')}
            placeholder={t('steam.paths.workshopPlaceholder')}
            value={values.steamWorkshopPath}
            error={fieldErrors.steamWorkshopPath}
            onChange={e => {
              setField('steamWorkshopPath', e.target.value);
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">{t('steam.paths.workshopHint')}</p>
          <WorkshopCapacityBar storage={settings.storageStats?.workshop} />
        </div>

        <div className="space-y-1">
          <Input
            label={t('steam.paths.metaLabel')}
            placeholder={t('steam.paths.metaPlaceholder')}
            value={values.steamMetaPath}
            error={fieldErrors.steamMetaPath}
            onChange={e => {
              setField('steamMetaPath', e.target.value);
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">{t('steam.paths.metaHint')}</p>
        </div>
      </div>
    </Card>
  );
}
