import { Trans, useTranslation } from 'react-i18next';

import { FolderSearch } from 'lucide-react';

import type {
  ServerFsCheckStatus,
  ServerFsDiagnosticIssueDto,
  ServerFsPathStatusDto,
  ServerFsPathTarget,
  ValidateServerPathsResponseDto,
} from '@aegis/api-contracts';
import {
  Button,
  Card,
  Input,
  Notice,
  Select,
  type SelectOption,
  StatusTag,
  type StatusTagSemanticStatus,
  Tag,
} from '@aegis/ui';
import { i18n, resolveServerFsIssueMessage } from '@aegis/web/core';

export interface StoragePathsCardProps {
  installPath: string;
  missionPath: string;
  isServerLocked: boolean;
  isValidating: boolean;
  installPathError?: string;
  missionPathError?: string;
  validationResult: ValidateServerPathsResponseDto | null;
  onChangeInstallPath: (value: string) => void;
  onMissionPathChange: (value: string) => void;
  onValidatePaths: () => void;
}

function trimEdgeSeparators(value: string, trimLeading: boolean): string {
  let start = 0;
  let end = value.length;
  if (trimLeading) {
    while (start < end && (value[start] === '/' || value[start] === '\\')) {
      start += 1;
    }
  }
  while (end > start && (value[end - 1] === '/' || value[end - 1] === '\\')) {
    end -= 1;
  }
  return value.slice(start, end);
}

function joinDerivedPath(basePath: string, ...relativeSegments: string[]): string {
  const trimmedBase = basePath.trim();
  const cleanSegments = relativeSegments
    .map(segment => trimEdgeSeparators(segment.trim(), true))
    .filter(Boolean);
  if (cleanSegments.length === 0) {
    return '';
  }
  const useBackslash = trimmedBase.includes('\\') && !trimmedBase.includes('/');
  const separator = useBackslash ? '\\' : '/';
  const normalizedRelative = cleanSegments
    .join('/')
    .replaceAll('\\', '/')
    .replaceAll('/', separator);
  if (!trimmedBase) {
    return normalizedRelative;
  }
  const cleanBase = trimEdgeSeparators(trimmedBase, false);
  const prefix = cleanBase === '' && trimmedBase.startsWith('/') ? '' : cleanBase;
  return `${prefix}${separator}${normalizedRelative}`;
}

const STATUS_TAG_STATUS: Record<ServerFsCheckStatus, StatusTagSemanticStatus> = {
  valid: 'success',
  warning: 'warning',
  error: 'danger',
  skipped: 'neutral',
};

function groupIssuesByTarget(
  issues: ServerFsDiagnosticIssueDto[],
): Record<ServerFsPathTarget, ServerFsDiagnosticIssueDto[]> {
  const grouped: Record<ServerFsPathTarget, ServerFsDiagnosticIssueDto[]> = {
    installPath: [],
    profilePath: [],
    battleyePath: [],
    missionPath: [],
  };
  for (const issue of issues) {
    grouped[issue.target].push(issue);
  }
  return grouped;
}

function renderOverallNotice(result: ValidateServerPathsResponseDto) {
  const count = result.issues.length;
  const values = { platform: result.platform };
  const components = { platform: <code className="font-mono" /> };

  if (!result.valid) {
    return (
      <Notice variant="danger" title={i18n.t('serverSettings.storage.issuesTitle')}>
        {i18n.t('serverSettings.storage.issuesBody', { count })}
      </Notice>
    );
  }

  if (count > 0) {
    return (
      <Notice variant="warning" title={i18n.t('serverSettings.storage.warningsTitle')}>
        <Trans
          i18nKey="serverSettings.storage.warningsBody"
          count={count}
          values={values}
          components={components}
        />
      </Notice>
    );
  }

  return (
    <Notice variant="success" title={i18n.t('serverSettings.storage.verifiedTitle')}>
      <Trans
        i18nKey="serverSettings.storage.verifiedBody"
        values={values}
        components={components}
      />
    </Notice>
  );
}

/**
 * Compact validation status rendered directly under the field it describes.
 * The field itself already shows the path, so only the status and any extra
 * facts (executable, mission contents, issues) are rendered here.
 */
function PathDiagnostics({
  status,
  issues,
}: {
  status: ServerFsPathStatusDto;
  issues: ServerFsDiagnosticIssueDto[];
}) {
  const { t } = useTranslation();
  const showMissionContents =
    status.target === 'missionPath' &&
    status.exists &&
    status.isDirectory &&
    typeof status.hasInitScript === 'boolean' &&
    typeof status.hasEconomyDb === 'boolean';

  return (
    <div data-testid={`path-diagnostics-${status.target}`} className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusTag
          status={STATUS_TAG_STATUS[status.status]}
          label={t(`serverSettings.storage.status.${status.status}`)}
        />

        {status.target === 'installPath' && status.executablePath && (
          <span className="text-caption font-mono text-[var(--color-text-secondary)] break-all">
            {t('serverSettings.storage.executable', { path: status.executablePath })}
          </span>
        )}

        {showMissionContents && (
          <>
            <Tag variant="subtle" color={status.hasInitScript ? 'success' : 'danger'} mono>
              {status.hasInitScript
                ? t('serverSettings.storage.filePresent', { file: 'init.c' })
                : t('serverSettings.storage.fileMissing', { file: 'init.c' })}
            </Tag>
            <Tag variant="subtle" color={status.hasEconomyDb ? 'success' : 'warning'} mono>
              {status.hasEconomyDb
                ? t('serverSettings.storage.filePresent', { file: 'db/' })
                : t('serverSettings.storage.fileMissing', { file: 'db/' })}
            </Tag>
          </>
        )}
      </div>

      {issues.length > 0 && (
        <ul className="space-y-1">
          {issues.map((issue, idx) => (
            <li
              key={`${issue.code}-${idx}`}
              className={`text-xs leading-snug ${
                issue.severity === 'error'
                  ? 'text-[var(--color-status-danger)]'
                  : 'text-[var(--color-status-warning)]'
              }`}
            >
              {resolveServerFsIssueMessage(issue)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StoragePathsCard({
  installPath,
  missionPath,
  isServerLocked,
  isValidating,
  installPathError,
  missionPathError,
  validationResult,
  onChangeInstallPath,
  onMissionPathChange,
  onValidatePaths,
}: StoragePathsCardProps) {
  const { t } = useTranslation();
  const issuesByTarget = validationResult
    ? groupIssuesByTarget(validationResult.issues)
    : undefined;
  const isValidationCurrent =
    validationResult !== null &&
    validationResult.paths.installPath.configuredPath === installPath.trim();

  const resolvedProfile =
    (isValidationCurrent ? validationResult.paths.profilePath.resolvedPath : null) ??
    (joinDerivedPath(installPath, 'profiles') || '—');
  const resolvedBattleye =
    (isValidationCurrent ? validationResult.paths.battleyePath.resolvedPath : null) ??
    (joinDerivedPath(installPath, 'profiles', 'BattlEye') || '—');

  const normalizedMissionPath = missionPath.trim().replaceAll('\\', '/');
  const discoveredMissions = validationResult?.discoveredMissions ?? [];
  const missionOptions: SelectOption<string>[] = discoveredMissions.map(mission => ({
    value: mission.relativePath,
    label: joinDerivedPath(installPath, mission.relativePath),
  }));
  if (
    normalizedMissionPath &&
    !missionOptions.some(option => option.value === normalizedMissionPath)
  ) {
    missionOptions.unshift({
      value: normalizedMissionPath,
      label: joinDerivedPath(installPath, normalizedMissionPath),
    });
  }

  return (
    <Card
      title={t('serverSettings.storage.title')}
      subtitle={t('serverSettings.storage.subtitle')}
      actions={
        <div className="flex flex-col items-end gap-1.5">
          <Button
            type="button"
            variant="secondary"
            leftIcon={FolderSearch}
            isLoading={isValidating}
            disabled={isValidating}
            onClick={onValidatePaths}
          >
            {t('serverSettings.storage.validate')}
          </Button>
          <p className="max-w-xs text-right text-xs text-[var(--color-text-secondary)]">
            {t('serverSettings.storage.validateHint')}
          </p>
        </div>
      }
    >
      <div className="p-1 sm:p-2 space-y-4">
        {validationResult && renderOverallNotice(validationResult)}

        <div className="grid grid-cols-1 gap-4">
          <div className="space-y-2">
            <Input
              id="server-install-path"
              label={t('serverSettings.storage.installPath')}
              placeholder={t('serverSettings.storage.installPathPlaceholder')}
              value={installPath}
              disabled={isServerLocked}
              error={installPathError}
              onChange={e => onChangeInstallPath(e.target.value)}
            />
            {validationResult && issuesByTarget && (
              <PathDiagnostics
                status={validationResult.paths.installPath}
                issues={issuesByTarget.installPath}
              />
            )}
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--color-text-secondary)]">
              {t('serverSettings.storage.profileDirectory')}
            </span>
            <p
              data-testid="derived-profile-path"
              className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--color-text-main)] break-all"
            >
              {resolvedProfile}
            </p>
            {validationResult && issuesByTarget && (
              <PathDiagnostics
                status={validationResult.paths.profilePath}
                issues={issuesByTarget.profilePath}
              />
            )}
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--color-text-secondary)]">
              {t('serverSettings.storage.battleyeDirectory')}
            </span>
            <p
              data-testid="derived-battleye-path"
              className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--color-text-main)] break-all"
            >
              {resolvedBattleye}
            </p>
            {validationResult && issuesByTarget && (
              <PathDiagnostics
                status={validationResult.paths.battleyePath}
                issues={issuesByTarget.battleyePath}
              />
            )}
          </div>

          <div className="space-y-2">
            <Select
              id="missionPath"
              name="missionPath"
              label={t('serverSettings.storage.mission')}
              placeholder={t('serverSettings.storage.missionPlaceholder')}
              emptyText={t('serverSettings.storage.missionEmpty')}
              disabled={isServerLocked}
              error={missionPathError}
              options={missionOptions}
              value={normalizedMissionPath}
              onChange={value => {
                if (value) {
                  onMissionPathChange(value);
                }
              }}
            />
            {validationResult && issuesByTarget && (
              <PathDiagnostics
                status={validationResult.paths.missionPath}
                issues={issuesByTarget.missionPath}
              />
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
