import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type {
  SteamCmdCandidateDto,
  SteamCmdHealthStatus,
  SteamSettingsDto,
} from '@aegis/api-contracts';
import { Button, Card, Confirmation, Input, ProgressBar, showToast, Tag } from '@aegis/ui';
import { notifyApiError, notifyInfo } from '@aegis/web/core';

import { useInvalidateSteamSettings } from '../hooks/useInvalidateSteamSettings';
import { useSteamCmdHealth } from '../hooks/useSteamCmdHealth';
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

const HEALTH_TAG_COLORS: Record<
  SteamCmdHealthStatus,
  'success' | 'default' | 'danger' | 'warning'
> = {
  ready: 'success',
  not_configured: 'default',
  not_found: 'danger',
  not_executable: 'warning',
};

type PathKey = 'steamCmdPath' | 'steamWorkshopPath' | 'steamMetaPath';

interface PathFieldProps {
  field: PathKey;
  i18nKey: 'steamCmd' | 'workshop' | 'meta';
  settings: SteamSettingsDto;
  form: SteamSettingsFormState;
  statusTag?: ReactNode;
  children?: ReactNode;
}

/** One path input; the "Not configured" tag follows the saved value, not the typed one. */
function PathField({ field, i18nKey, settings, form, statusTag, children }: PathFieldProps) {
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
        {statusTag ??
          (notConfigured && (
            <Tag variant="subtle" color="default" id={tagId}>
              {t('steam.paths.notConfigured')}
            </Tag>
          ))}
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
  steamCmdVersion?: string;
}

export function SteamStoragePathsCard({
  settings,
  form,
  steamCmdVersion,
}: SteamStoragePathsCardProps) {
  const { t } = useTranslation();
  const { health } = useSteamCmdHealth();
  const invalidateSteamSettings = useInvalidateSteamSettings();
  const [candidates, setCandidates] = useState<SteamCmdCandidateDto[] | null>(null);
  const [isInstallConfirmOpen, setIsInstallConfirmOpen] = useState(false);

  const detectMutation = useMutation({
    mutationFn: () => apiClient.steam.detectSteamCmd(),
    onSuccess: data => {
      setCandidates(data.candidates);
      if (data.candidates.length === 0) {
        notifyInfo(t('steam.health.detectNoneTitle'), t('steam.health.detectNoneDescription'));
      }
    },
    onError: err => {
      notifyApiError(err, t('steam.health.detectFailed'));
    },
  });

  const installMutation = useMutation({
    mutationFn: () => apiClient.steam.installSteamCmd(),
    onSuccess: result => {
      setIsInstallConfirmOpen(false);
      setCandidates(null);
      form.setField('steamCmdPath', result.installedPath);
      invalidateSteamSettings();
      showToast.success(
        t('steam.health.installSuccessTitle'),
        t('steam.health.installSuccessDescription', { path: result.installedPath }),
      );
    },
    onError: err => {
      setIsInstallConfirmOpen(false);
      notifyApiError(err, t('steam.health.installFailed'));
    },
  });

  const steamCmdStatusTag = health ? (
    <Tag variant="subtle" color={HEALTH_TAG_COLORS[health.status]}>
      {health.status === 'ready' &&
      steamCmdVersion &&
      // An edited, unsaved path was not the one checked.
      form.values.steamCmdPath === (settings.steamCmdPath ?? '')
        ? t('steam.health.foundVersion', { version: steamCmdVersion })
        : t(`steam.health.status.${health.status}`)}
    </Tag>
  ) : undefined;

  return (
    <Card title={t('steam.paths.title')} subtitle={t('steam.paths.subtitle')}>
      <div className="space-y-4 pt-2">
        <PathField
          field="steamCmdPath"
          i18nKey="steamCmd"
          settings={settings}
          form={form}
          statusTag={steamCmdStatusTag}
        >
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              leftIcon={Search}
              isLoading={detectMutation.isPending}
              onClick={() => detectMutation.mutate()}
            >
              {t('steam.health.detectAction')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              leftIcon={Download}
              isLoading={installMutation.isPending}
              onClick={() => setIsInstallConfirmOpen(true)}
            >
              {t('steam.health.installAction')}
            </Button>
          </div>

          {candidates && candidates.length > 0 && (
            <div className="mt-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 space-y-2">
              <p className="text-xs font-medium text-[var(--color-text-secondary)]">
                {t('steam.health.detectFoundTitle', { count: candidates.length })}
              </p>
              <div className="flex flex-col gap-1.5">
                {candidates.map(candidate => (
                  <button
                    key={candidate.path}
                    type="button"
                    onClick={() => {
                      form.setField('steamCmdPath', candidate.path);
                      setCandidates(null);
                    }}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-left text-xs hover:border-[var(--color-primary)] transition-colors"
                  >
                    <span className="font-mono text-[var(--color-text-main)] truncate">
                      {candidate.path}
                    </span>
                    <Tag variant="subtle" color={candidate.executable ? 'success' : 'warning'}>
                      {t(`steam.health.sources.${candidate.source}`)}
                    </Tag>
                  </button>
                ))}
              </div>
            </div>
          )}
        </PathField>

        <PathField field="steamWorkshopPath" i18nKey="workshop" settings={settings} form={form}>
          <WorkshopCapacityBar storage={settings.storageStats?.workshop} />
        </PathField>
        <PathField field="steamMetaPath" i18nKey="meta" settings={settings} form={form} />
      </div>

      {isInstallConfirmOpen && (
        <Confirmation
          title={t('steam.health.installConfirmTitle')}
          description={t('steam.health.installConfirmDescription')}
          confirmLabel={t('steam.health.installConfirmButton')}
          cancelLabel={t('common.actions.cancel')}
          isLoading={installMutation.isPending}
          onConfirm={() => installMutation.mutate()}
          onCancel={() => setIsInstallConfirmOpen(false)}
        />
      )}
    </Card>
  );
}
