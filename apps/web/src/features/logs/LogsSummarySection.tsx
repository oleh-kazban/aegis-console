import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChevronDown, ChevronRight, Search } from 'lucide-react';

import type {
  LogSeverity,
  ServerLogIssueGroupDto,
  ServerLogSummaryResponseDto,
} from '@aegis/api-contracts';
import { Button, formatFileSize, Notice, Tag } from '@aegis/ui';

export interface LogsSummarySectionProps {
  summary: ServerLogSummaryResponseDto | undefined;
  onInspect: (searchHint: string, severity?: LogSeverity) => void;
}

function formatTimeRange(firstSeen: string | null, lastSeen: string | null): string | null {
  if (!firstSeen || !lastSeen) {
    return null;
  }
  return firstSeen === lastSeen ? firstSeen : `${firstSeen} – ${lastSeen}`;
}

function IssueRow({
  issue,
  onInspect,
}: {
  issue: ServerLogIssueGroupDto;
  onInspect: (searchHint: string, severity?: LogSeverity) => void;
}) {
  const { t } = useTranslation();
  const lineMeta =
    issue.firstLineNumber === issue.lastLineNumber
      ? t('logs.summary.lineSingle', { line: issue.firstLineNumber })
      : t('logs.summary.lineRange', {
          first: issue.firstLineNumber,
          last: issue.lastLineNumber,
        });
  const timeRange = formatTimeRange(issue.firstSeen, issue.lastSeen);

  return (
    <li className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-3 py-2 last:border-b-0">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Tag color={issue.severity === 'error' ? 'danger' : 'warning'}>
            {t('logs.summary.occurrences', { count: issue.count })}
          </Tag>
          <span className="truncate font-mono text-xs text-[var(--color-text-main)]">
            {issue.sample}
          </span>
        </div>
        {issue.frame && (
          <p className="truncate font-mono text-xs text-[var(--color-text-muted)]">{issue.frame}</p>
        )}
        <p className="text-xs text-[var(--color-text-muted)]">
          {timeRange ? `${lineMeta} · ${timeRange}` : lineMeta}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        leftIcon={Search}
        onClick={() => onInspect(issue.searchHint, issue.severity)}
      >
        {t('logs.summary.filterAction')}
      </Button>
    </li>
  );
}

export function LogsSummarySection({ summary, onInspect }: LogsSummarySectionProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  if (!summary?.file) {
    return null;
  }

  const hasDiagnostics = summary.diagnostics.length > 0;
  const totalIssues = summary.errorCount + summary.warningCount;

  return (
    <div className="flex flex-col gap-2">
      {hasDiagnostics && (
        <Notice variant="danger" title={t('logs.diagnostics.title')}>
          <ul className="mt-1.5 space-y-1.5">
            {summary.diagnostics.map(item => (
              <li
                key={`${item.code}-${item.lineNumber}`}
                className="flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span className="min-w-0 flex-1">
                  <strong className="font-medium">
                    {t(`logs.diagnostics.codes.${item.code}`)}
                  </strong>
                  {' · '}
                  <span>{t('logs.summary.lineSingle', { line: item.lineNumber })}</span>
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={Search}
                  onClick={() => onInspect(item.searchHint, item.severity)}
                >
                  {t('logs.diagnostics.inspect')}
                </Button>
              </li>
            ))}
          </ul>
        </Notice>
      )}

      {totalIssues > 0 && (
        <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(prev => !prev)}
            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--color-surface-hover)]"
          >
            <span className="flex flex-wrap items-center gap-2">
              {expanded ? (
                <ChevronDown className="h-4 w-4 text-[var(--color-text-muted)]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[var(--color-text-muted)]" />
              )}
              <span className="font-medium text-[var(--color-text-main)]">
                {t('logs.summary.toggle')}
              </span>
              {summary.errorCount > 0 && (
                <Tag color="danger">{t('logs.summary.errors', { count: summary.errorCount })}</Tag>
              )}
              {summary.warningCount > 0 && (
                <Tag color="warning">
                  {t('logs.summary.warnings', { count: summary.warningCount })}
                </Tag>
              )}
              <span className="text-[var(--color-text-muted)]">
                {t('logs.summary.uniqueCount', { count: summary.issues.length })}
              </span>
            </span>
            {summary.truncated && (
              <span className="text-[var(--color-text-muted)]">
                {t('logs.summary.truncated', { size: formatFileSize(summary.scannedBytes) })}
              </span>
            )}
          </button>

          {expanded && (
            <ul className="max-h-72 overflow-y-auto border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
              {summary.issues.map(issue => (
                <IssueRow key={issue.fingerprint} issue={issue} onInspect={onInspect} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
