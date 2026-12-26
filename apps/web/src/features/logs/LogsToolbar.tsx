import type { SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { Download, FileText, RefreshCw, Search, X } from 'lucide-react';

import type { LogSearchMode, LogSeverityFilter, ServerLogFileDto } from '@aegis/api-contracts';
import { Button, formatFileSize, Input, Select, type SelectOption } from '@aegis/ui';

export interface LogsToolbarProps {
  files: readonly ServerLogFileDto[];
  activeFile: string | null;
  selectedFile: string | undefined;
  onSelectFile: (file: string) => void;
  draftQuery: string;
  onDraftQueryChange: (value: string) => void;
  onSubmitSearch: () => void;
  onClearSearch: () => void;
  isSearchActive: boolean;
  mode: LogSearchMode;
  onToggleRegex: () => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  contextLines: number;
  onToggleContext: () => void;
  severity: LogSeverityFilter;
  onSeverityChange: (severity: LogSeverityFilter) => void;
  canDownload: boolean;
  isDownloading: boolean;
  onDownload: () => void;
  isExportingIncident: boolean;
  onExportIncident: () => void;
  isRefreshing: boolean;
  onRefresh: () => void;
}

const SEVERITY_OPTIONS: readonly LogSeverityFilter[] = ['all', 'warning', 'error'];

export function LogsToolbar({
  files,
  activeFile,
  selectedFile,
  onSelectFile,
  draftQuery,
  onDraftQueryChange,
  onSubmitSearch,
  onClearSearch,
  isSearchActive,
  mode,
  onToggleRegex,
  caseSensitive,
  onToggleCaseSensitive,
  contextLines,
  onToggleContext,
  severity,
  onSeverityChange,
  canDownload,
  isDownloading,
  onDownload,
  isExportingIncident,
  onExportIncident,
  isRefreshing,
  onRefresh,
}: LogsToolbarProps) {
  const { t, i18n } = useTranslation();

  const fileOptions: SelectOption<string>[] = files.map(file => {
    const formattedDate = new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date(file.modifiedAt));
    return {
      value: file.name,
      label: file.name,
      description: `${formatFileSize(file.size)} · ${formattedDate}`,
      badge: activeFile === file.name ? t('logs.fileSelect.liveBadge') : undefined,
    };
  });

  const handleSearchSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmitSearch();
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      {/* Row 1: File dropdown + Download & Refresh */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-64 flex-1">
          <Select
            aria-label={t('logs.fileSelect.label')}
            options={fileOptions}
            value={selectedFile ?? files[0]?.name}
            onChange={value => {
              if (value) onSelectFile(value);
            }}
            placeholder={t('logs.fileSelect.placeholder')}
            disabled={files.length === 0}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            leftIcon={RefreshCw}
            onClick={onRefresh}
            isLoading={isRefreshing}
          >
            {t('logs.actions.refresh')}
          </Button>
          <Button
            variant="secondary"
            leftIcon={Download}
            onClick={onDownload}
            disabled={!canDownload}
            isLoading={isDownloading}
          >
            {isDownloading ? t('logs.actions.downloading') : t('logs.actions.download')}
          </Button>
          <Button
            variant="secondary"
            leftIcon={FileText}
            onClick={onExportIncident}
            isLoading={isExportingIncident}
          >
            {isExportingIncident
              ? t('logs.actions.exportingIncident')
              : t('logs.actions.exportIncident')}
          </Button>
        </div>
      </div>

      {/* Row 2: Server-side search + options + severity filter */}
      <div className="flex flex-wrap items-center gap-2">
        <form
          onSubmit={handleSearchSubmit}
          className="flex min-w-64 flex-1 flex-wrap items-center gap-1.5"
        >
          <div className="relative min-w-48 flex-1">
            <Input
              aria-label={t('logs.search.placeholder')}
              placeholder={t('logs.search.placeholder')}
              value={draftQuery}
              onChange={event => onDraftQueryChange(event.target.value)}
              leftIcon={Search}
              disabled={!canDownload}
            />
          </div>
          <Button
            type="button"
            variant={caseSensitive ? 'primary' : 'secondary'}
            aria-pressed={caseSensitive}
            aria-label={t('logs.search.caseSensitive')}
            title={t('logs.search.caseSensitive')}
            onClick={onToggleCaseSensitive}
            disabled={!canDownload}
          >
            {'Aa'}
          </Button>
          <Button
            type="button"
            variant={mode === 'regex' ? 'primary' : 'secondary'}
            aria-pressed={mode === 'regex'}
            aria-label={t('logs.search.regex')}
            title={t('logs.search.regex')}
            onClick={onToggleRegex}
            disabled={!canDownload}
          >
            {'.*'}
          </Button>
          <Button
            type="button"
            variant={contextLines > 0 ? 'primary' : 'secondary'}
            aria-pressed={contextLines > 0}
            aria-label={t('logs.search.context')}
            title={t('logs.search.context')}
            onClick={onToggleContext}
            disabled={!canDownload}
          >
            {'±2'}
          </Button>
          <Button type="submit" variant="primary" disabled={!canDownload}>
            {t('logs.search.submit')}
          </Button>
          {isSearchActive && (
            <Button type="button" variant="ghost" leftIcon={X} onClick={onClearSearch}>
              {t('logs.search.clear')}
            </Button>
          )}
        </form>

        <div
          role="group"
          aria-label={t('logs.severity.label')}
          className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5"
        >
          {SEVERITY_OPTIONS.map(option => (
            <Button
              key={option}
              type="button"
              variant={severity === option ? 'primary' : 'ghost'}
              aria-pressed={severity === option}
              onClick={() => onSeverityChange(option)}
              disabled={!canDownload}
            >
              {t(`logs.severity.${option}`)}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
