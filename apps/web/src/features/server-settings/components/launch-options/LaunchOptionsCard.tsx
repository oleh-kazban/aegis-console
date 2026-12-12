import { Trans, useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';

import { compileLaunchCommand } from '@aegis/dayz-config';
import { Card, Input, Notice, Skeleton, Toggle } from '@aegis/ui';
import { serverQueries } from '@aegis/web/core';

import { CompiledCommandPanel } from './CompiledCommandPanel';
import {
  LAUNCH_BOOLEAN_OPTIONS,
  LAUNCH_OPTION_FIELD_ERROR_KEYS,
  type LaunchOptionsFormState,
  toLaunchOptionsDto,
} from './launch-options.utils';

export interface LaunchOptionsCardProps {
  serverId: string;
  /** Current (possibly unsaved) form values the preview is compiled from. */
  installPath: string;
  profilePath: string;
  gamePort: number;
  value: LaunchOptionsFormState;
  onChange: (next: LaunchOptionsFormState) => void;
  errors: Partial<Record<string, string>>;
  disabled: boolean;
  /** True while the settings form differs from the saved server. */
  hasUnsavedChanges: boolean;
}

export function LaunchOptionsCard({
  serverId,
  installPath,
  profilePath,
  gamePort,
  value,
  onChange,
  errors,
  disabled,
  hasUnsavedChanges,
}: LaunchOptionsCardProps) {
  const { t } = useTranslation();
  // Platform and mod folders come from the server; everything else is compiled locally with the
  // same shared compiler the backend and process supervisor use, so the preview tracks edits.
  const contextQuery = useQuery(serverQueries.launchCommand(serverId));
  const context = contextQuery.data;

  const compiled = context
    ? compileLaunchCommand({
        platform: context.platform,
        installPath,
        profilePath,
        gamePort,
        launchOptions: toLaunchOptionsDto(value),
        mods: context.mods,
      })
    : null;
  // Mod folders are checked against the disk, which only the server can do.
  const folderIssues = context?.command.issues.filter(
    issue => issue.code === 'LAUNCH_MOD_FOLDER_NOT_FOUND',
  );
  const command =
    compiled && folderIssues?.length
      ? {
          ...compiled,
          ready: false,
          issues: [...compiled.issues.filter(issue => issue.severity === 'error'), ...folderIssues],
        }
      : compiled;

  const update = (patch: Partial<LaunchOptionsFormState>) => onChange({ ...value, ...patch });

  return (
    <Card title={t('serverSettings.launch.title')} subtitle={t('serverSettings.launch.subtitle')}>
      <div className="space-y-6 p-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            id="launch-cpu-count"
            label={t('serverSettings.launch.cpuCount')}
            type="number"
            inputMode="numeric"
            value={value.cpuCount}
            placeholder={t('serverSettings.launch.engineDefault')}
            disabled={disabled}
            error={errors[LAUNCH_OPTION_FIELD_ERROR_KEYS.cpuCount]}
            onChange={e => update({ cpuCount: e.target.value })}
          />
          <Input
            id="launch-limit-fps"
            label={t('serverSettings.launch.fpsLimit')}
            type="number"
            inputMode="numeric"
            value={value.limitFPS}
            placeholder={t('serverSettings.launch.engineDefault')}
            disabled={disabled}
            error={errors[LAUNCH_OPTION_FIELD_ERROR_KEYS.limitFPS]}
            onChange={e => update({ limitFPS: e.target.value })}
          />
        </div>

        <p className="-mt-3 text-xs text-[var(--color-text-muted)]">
          <Trans
            i18nKey="serverSettings.launch.hint"
            components={{
              cpu: <code className="font-mono" />,
              fps: <code className="font-mono" />,
            }}
          />
        </p>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {LAUNCH_BOOLEAN_OPTIONS.map(option => (
            <Toggle
              key={option.key}
              id={`launch-${option.key}`}
              checked={value[option.key]}
              disabled={disabled}
              color={option.key === 'filePatching' ? 'danger' : 'primary'}
              label={
                <span>
                  {t(`serverSettings.launch.options.${option.key}.label`)}{' '}
                  <code className="font-mono text-xs">{option.flag}</code>
                </span>
              }
              description={t(`serverSettings.launch.options.${option.key}.description`)}
              onChange={e => update({ [option.key]: e.target.checked })}
            />
          ))}
        </div>

        {contextQuery.isPending && (
          <div role="status" aria-label={t('serverSettings.launch.loading')} className="space-y-2">
            <span className="sr-only">{t('serverSettings.launch.loading')}</span>
            <Skeleton decorative width={160} height={16} />
            <Skeleton decorative height={96} />
          </div>
        )}
        {contextQuery.isError && (
          <Notice variant="danger" title={t('serverSettings.launch.unavailableTitle')}>
            {t('serverSettings.launch.unavailableBody')}
          </Notice>
        )}
        {command && <CompiledCommandPanel command={command} isUnsaved={hasUnsavedChanges} />}
      </div>
    </Card>
  );
}
