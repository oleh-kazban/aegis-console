import { useTranslation } from 'react-i18next';

import type { LogCleanupPreviewDto, LogRetentionPolicyDto } from '@aegis/api-contracts';
import { formatFileSize, formatTimestamp, Notice } from '@aegis/ui';

const MAX_SHOWN_ERRORS = 5;

export interface LogRetentionRunStatusProps {
  policy: LogRetentionPolicyDto;
  preview: LogCleanupPreviewDto | undefined;
}

/** Dry-run preview of the form values and the outcome of the last run. */
export function LogRetentionRunStatus({ policy, preview }: LogRetentionRunStatusProps) {
  const { t } = useTranslation();
  const { lastRunAt, lastRunSummary } = policy;
  const hasEligible =
    preview !== undefined &&
    (preview.logsToArchiveCount > 0 ||
      preview.logsToDeleteCount > 0 ||
      preview.dumpsToDeleteCount > 0 ||
      preview.archivesToDeleteCount > 0);

  return (
    <>
      {preview && (
        <Notice variant="info" title={t('maintenance.logRetention.preview.heading')}>
          <div className="space-y-1 text-xs">
            <p className="tabular-nums">
              {hasEligible
                ? t('maintenance.logRetention.preview.eligibleSummary', {
                    archiveCount: preview.logsToArchiveCount,
                    deleteCount: preview.logsToDeleteCount,
                    dumpCount: preview.dumpsToDeleteCount,
                    archiveDeleteCount: preview.archivesToDeleteCount,
                    size: formatFileSize(preview.estimatedReclaimableBytes),
                  })
                : t('maintenance.logRetention.preview.nothingEligible')}
            </p>
            {preview.skippedActiveFiles > 0 && (
              <p className="text-[var(--color-text-muted)]">
                {t('maintenance.logRetention.preview.liveGuardNote', {
                  count: preview.skippedActiveFiles,
                })}
              </p>
            )}
          </div>
        </Notice>
      )}

      {lastRunAt && lastRunSummary && (
        <p className="text-xs tabular-nums text-[var(--color-text-muted)]">
          {t('maintenance.logRetention.preview.lastRun', {
            time: formatTimestamp(lastRunAt),
            trigger: t(`maintenance.logRetention.preview.triggers.${lastRunSummary.trigger}`),
            size: formatFileSize(lastRunSummary.reclaimedBytes),
          })}
        </p>
      )}

      {lastRunSummary && lastRunSummary.errors.length > 0 && (
        <Notice
          variant="danger"
          title={t('maintenance.logRetention.preview.lastRunErrors', {
            count: lastRunSummary.errors.length,
          })}
        >
          <ul className="list-disc space-y-1 pl-4 text-xs">
            {lastRunSummary.errors.slice(0, MAX_SHOWN_ERRORS).map((error, index) => (
              <li key={index} className="break-words">
                {error}
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </>
  );
}
