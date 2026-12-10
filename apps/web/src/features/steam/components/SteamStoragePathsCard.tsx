import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { SteamSettingsDto } from '@aegis/api-contracts';
import { Card, Input, ProgressBar, Tag } from '@aegis/ui';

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

type PathKey = 'steamCmdPath' | 'steamWorkshopPath' | 'steamMetaPath';

interface PathFieldProps {
  field: PathKey;
  i18nKey: 'steamCmd' | 'workshop' | 'meta';
  settings: SteamSettingsDto;
  form: SteamSettingsFormState;
  children?: ReactNode;
}

/** One path input; the "Not configured" tag follows the saved value, not the typed one. */
function PathField({ field, i18nKey, settings, form, children }: PathFieldProps) {
  const { t } = useTranslation();
  const tagId = useId();
  const hintId = useId();
  const notConfigured = settings[field] === null;

  return (
    <div className="space-y-1">
      <Input
        label={t(`steam.paths.${i18nKey}Label`)}
        placeholder={t(`steam.paths.${i18nKey}Placeholder`)}
        value={form.values[field]}
        error={form.fieldErrors[field]}
        aria-describedby={notConfigured ? `${tagId} ${hintId}` : hintId}
        onChange={e => {
          form.setField(field, e.target.value);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        {notConfigured && (
          <Tag variant="subtle" color="default" id={tagId}>
            {t('steam.paths.notConfigured')}
          </Tag>
        )}
        <p id={hintId} className="text-xs text-[var(--color-text-muted)]">
          {t(`steam.paths.${i18nKey}Hint`)}
        </p>
      </div>
      {children}
    </div>
  );
}

interface SteamStoragePathsCardProps {
  settings: SteamSettingsDto;
  form: SteamSettingsFormState;
}

export function SteamStoragePathsCard({ settings, form }: SteamStoragePathsCardProps) {
  const { t } = useTranslation();

  return (
    <Card title={t('steam.paths.title')} subtitle={t('steam.paths.subtitle')}>
      <div className="space-y-4 pt-2">
        <PathField field="steamCmdPath" i18nKey="steamCmd" settings={settings} form={form} />
        <PathField field="steamWorkshopPath" i18nKey="workshop" settings={settings} form={form}>
          <WorkshopCapacityBar storage={settings.storageStats?.workshop} />
        </PathField>
        <PathField field="steamMetaPath" i18nKey="meta" settings={settings} form={form} />
      </div>
    </Card>
  );
}
