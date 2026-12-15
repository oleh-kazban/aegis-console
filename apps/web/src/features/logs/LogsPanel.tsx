import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type {
  LogSearchMode,
  LogSeverity,
  LogSeverityFilter,
  ServerLogKind,
  ServerLogLinesEventDto,
  ServerLogRotatedEventDto,
  ServerSummaryDto,
} from '@aegis/api-contracts';
import {
  Button,
  formatFileSize,
  type LogHighlightOptions,
  LogViewer,
  Notice,
  showToast,
  Skeleton,
  StatusTag,
} from '@aegis/ui';
import { serverQueries, serverQueryKeys } from '@aegis/web/core';

import { useServerLogStream } from '../../core/logs/useServerLogStream';

import { AdmEventsView } from './AdmEventsView';
import {
  appendLiveLines,
  appendRotationSeparator,
  createInitialLiveBuffer,
  isInvalidRegexError,
  type LiveBufferState,
  projectLiveBuffer,
  projectSearchMatches,
  resolveStatusTag,
  triggerBlobDownload,
} from './logs.helpers';
import { LogsSummarySection } from './LogsSummarySection';
import { LogsToolbar } from './LogsToolbar';

export interface LogsPanelProps {
  server: ServerSummaryDto;
  kind: ServerLogKind;
  selectedFile: string | undefined;
  onSelectFile: (file: string | undefined) => void;
}

interface StreamOverlay {
  seedKey: string;
  buffer: LiveBufferState;
  currentFileName: string | null;
}

export function LogsPanel({ server, kind, selectedFile, onSelectFile }: LogsPanelProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [draftQuery, setDraftQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [mode, setMode] = useState<LogSearchMode>('text');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [contextLines, setContextLines] = useState(0);
  const [severity, setSeverity] = useState<LogSeverityFilter>('all');
  const [admViewMode, setAdmViewMode] = useState<'raw' | 'events'>('raw');
  const [isDownloading, setIsDownloading] = useState(false);
  const [isExportingIncident, setIsExportingIncident] = useState(false);
  const [overlay, setOverlay] = useState<StreamOverlay | null>(null);

  const filesQuery = useQuery(serverQueries.logFiles(server.id, kind));
  const tailQuery = useQuery(serverQueries.logTail(server.id, kind, selectedFile));

  const tail = tailQuery.data;
  const seedKey = tail
    ? `${tail.file?.name ?? 'none'}:${tail.offset}:${tailQuery.dataUpdatedAt}`
    : '';
  const baseBuffer = useMemo(
    () => (tail ? createInitialLiveBuffer(tail.lines, tail.firstLineNumber) : null),
    [tail],
  );

  const activeBuffer = overlay && overlay.seedKey === seedKey ? overlay.buffer : baseBuffer;
  const displayedFileName =
    (overlay && overlay.seedKey === seedKey ? overlay.currentFileName : tail?.file?.name) ??
    selectedFile ??
    null;

  const isSearchActive = submittedQuery.length > 0 || severity !== 'all';
  const searchParams = useMemo(
    () => ({
      file: displayedFileName ?? undefined,
      q: submittedQuery,
      mode,
      caseSensitive,
      severity,
      context: contextLines,
    }),
    [displayedFileName, submittedQuery, mode, caseSensitive, severity, contextLines],
  );

  const searchQuery = useQuery(
    serverQueries.logSearch(server.id, kind, searchParams, {
      enabled: isSearchActive && Boolean(displayedFileName),
    }),
  );

  const summaryQuery = useQuery(
    serverQueries.logSummary(server.id, kind, displayedFileName ?? undefined, {
      enabled: Boolean(displayedFileName),
    }),
  );

  const handleStreamLines = useCallback(
    (event: ServerLogLinesEventDto) => {
      if (!baseBuffer || !seedKey) return;
      setOverlay(prev => {
        const current = prev && prev.seedKey === seedKey ? prev.buffer : baseBuffer;
        return {
          seedKey,
          buffer: appendLiveLines(current, event.lines),
          currentFileName: event.file,
        };
      });
    },
    [baseBuffer, seedKey],
  );

  const handleStreamRotated = useCallback(
    (event: ServerLogRotatedEventDto) => {
      if (!baseBuffer || !seedKey) return;
      const label = t('logs.separator.rotated', { file: event.file.name });
      setOverlay(prev => {
        const current = prev && prev.seedKey === seedKey ? prev.buffer : baseBuffer;
        return {
          seedKey,
          buffer: appendRotationSeparator(current, label),
          currentFileName: event.file.name,
        };
      });
      void queryClient.invalidateQueries({
        queryKey: serverQueryKeys.logFiles(server.id, kind),
      });
    },
    [baseBuffer, seedKey, t, queryClient, server.id, kind],
  );

  const isAdmEventsMode = kind === 'adm' && admViewMode === 'events';
  const { status: streamStatus } = useServerLogStream({
    serverId: server.id,
    kind,
    file: tail?.file?.name ?? null,
    initialOffset: tail?.offset ?? 0,
    enabled: Boolean(tail?.live) && !isSearchActive && !isAdmEventsMode,
    onLines: handleStreamLines,
    onRotated: handleStreamRotated,
  });

  const liveProjection = useMemo(
    () => projectLiveBuffer(activeBuffer?.entries ?? []),
    [activeBuffer],
  );

  const searchProjection = useMemo(
    () =>
      projectSearchMatches(
        searchQuery.data?.matches ?? [],
        t('logs.separator.gap'),
        contextLines > 0,
      ),
    [searchQuery.data, t, contextLines],
  );

  const highlight: LogHighlightOptions | null = useMemo(() => {
    if (!isSearchActive || submittedQuery.length === 0) {
      return null;
    }
    return { query: submittedQuery, mode, caseSensitive };
  }, [isSearchActive, submittedQuery, mode, caseSensitive]);

  const handleSelectFile = (nextFile: string) => {
    const newestName = filesQuery.data?.files[0]?.name;
    onSelectFile(nextFile === newestName ? undefined : nextFile);
  };

  const handleRefresh = () => {
    void filesQuery.refetch();
    void tailQuery.refetch();
    void summaryQuery.refetch();
    if (isSearchActive) {
      void searchQuery.refetch();
    }
  };

  const handleInspectIssue = (searchHint: string, targetSeverity?: LogSeverity) => {
    setMode('text');
    setCaseSensitive(false);
    setDraftQuery(searchHint);
    setSubmittedQuery(searchHint);
    setSeverity(targetSeverity ?? 'all');
  };

  const handleDownload = async () => {
    if (!displayedFileName || isDownloading) return;
    setIsDownloading(true);
    try {
      const { blob, fileName } = await apiClient.servers.downloadLog(server.id, kind, {
        file: displayedFileName,
      });
      triggerBlobDownload(blob, fileName);
    } catch {
      showToast({ type: 'danger', title: t('logs.actions.downloadFailed') });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleExportIncident = async () => {
    if (isExportingIncident) return;
    setIsExportingIncident(true);
    try {
      const { blob, fileName } = await apiClient.servers.downloadIncidentSnapshot(server.id);
      triggerBlobDownload(blob, fileName);
    } catch {
      showToast({ type: 'danger', title: t('logs.actions.exportIncidentFailed') });
    } finally {
      setIsExportingIncident(false);
    }
  };

  const files = filesQuery.data?.files ?? [];
  const activeFile = filesQuery.data?.activeFile ?? null;
  const kindLabel = t(`logs.tabs.${kind}`);
  const projection = isSearchActive ? searchProjection : liveProjection;
  const tag = resolveStatusTag({
    isLiveTail: Boolean(tail?.live),
    streamStatus,
    selectedFile,
    activeFile,
  });

  let emptyText = t('logs.empty.noFiles', { kind: kindLabel });
  if (isSearchActive) {
    emptyText = t('logs.search.noMatches');
  } else if (displayedFileName) {
    emptyText = t('logs.empty.emptyFile');
  }

  return (
    <div className="flex flex-col gap-3">
      <LogsToolbar
        files={files}
        activeFile={activeFile}
        selectedFile={displayedFileName ?? undefined}
        onSelectFile={handleSelectFile}
        draftQuery={draftQuery}
        onDraftQueryChange={setDraftQuery}
        onSubmitSearch={() => setSubmittedQuery(draftQuery)}
        onClearSearch={() => {
          setDraftQuery('');
          setSubmittedQuery('');
          setSeverity('all');
        }}
        isSearchActive={isSearchActive}
        mode={mode}
        onToggleRegex={() => setMode(prev => (prev === 'regex' ? 'text' : 'regex'))}
        caseSensitive={caseSensitive}
        onToggleCaseSensitive={() => setCaseSensitive(prev => !prev)}
        contextLines={contextLines}
        onToggleContext={() => setContextLines(prev => (prev > 0 ? 0 : 2))}
        severity={severity}
        onSeverityChange={setSeverity}
        canDownload={Boolean(displayedFileName)}
        isDownloading={isDownloading}
        onDownload={() => void handleDownload()}
        isExportingIncident={isExportingIncident}
        onExportIncident={() => void handleExportIncident()}
        isRefreshing={filesQuery.isFetching || tailQuery.isFetching || searchQuery.isFetching}
        onRefresh={handleRefresh}
      />

      {tailQuery.isError && (
        <Notice variant="danger" title={t('logs.empty.loadFailedTitle')}>
          {t('logs.empty.loadFailedDescription')}
        </Notice>
      )}

      <LogsSummarySection summary={summaryQuery.data} onInspect={handleInspectIssue} />

      {searchQuery.isError && (
        <Notice variant="danger" title={t('logs.search.errorTitle')}>
          {isInvalidRegexError(searchQuery.error)
            ? t('logs.search.invalidRegex')
            : t('logs.search.errorDescription')}
        </Notice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
        <div className="flex items-center gap-2">
          <StatusTag status={tag.status} label={t(`logs.status.${tag.labelKey}`)} />
          {!isAdmEventsMode && !isSearchActive && tail?.file && (
            <span>
              {tail.truncated
                ? t('logs.status.showingTail', {
                    shown: projection.lines.length,
                    total: tail.totalLines,
                  })
                : t('logs.status.totalLines', { count: projection.lines.length })}
            </span>
          )}
          {!isAdmEventsMode && isSearchActive && searchQuery.data && (
            <span className="flex items-center gap-2">
              <span>{t('logs.search.matches', { count: searchQuery.data.matchCount })}</span>
              <span>{'·'}</span>
              <span>
                {t('logs.search.scanned', { size: formatFileSize(searchQuery.data.scannedBytes) })}
              </span>
              {searchQuery.data.truncated && (
                <>
                  <span>{'·'}</span>
                  <span className="text-[var(--color-status-warning)]">
                    {t('logs.search.truncated', { count: searchQuery.data.matchCount })}
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        {kind === 'adm' && (
          <div
            role="group"
            aria-label={t('logs.admEvents.modeLabel')}
            className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5"
          >
            <Button
              type="button"
              variant={admViewMode === 'raw' ? 'primary' : 'ghost'}
              aria-pressed={admViewMode === 'raw'}
              onClick={() => setAdmViewMode('raw')}
            >
              {t('logs.admEvents.rawMode')}
            </Button>
            <Button
              type="button"
              variant={admViewMode === 'events' ? 'primary' : 'ghost'}
              aria-pressed={admViewMode === 'events'}
              onClick={() => setAdmViewMode('events')}
            >
              {t('logs.admEvents.eventsMode')}
            </Button>
          </div>
        )}
      </div>

      {isAdmEventsMode && (
        <AdmEventsView serverId={server.id} file={displayedFileName ?? undefined} />
      )}
      {!isAdmEventsMode && tailQuery.isPending && <Skeleton className="h-96 w-full rounded-xl" />}
      {!isAdmEventsMode && !tailQuery.isPending && (
        <LogViewer
          ariaLabel={t('logs.viewerAriaLabel', { kind: kindLabel })}
          lines={projection.lines}
          lineNumbers={projection.lineNumbers}
          severities={projection.severities}
          separatorIndices={projection.separatorIndices}
          dimmedIndices={projection.dimmedIndices}
          highlight={highlight}
          following={!isSearchActive && Boolean(tail?.live)}
          height="65vh"
          emptyText={emptyText}
        />
      )}
    </div>
  );
}
