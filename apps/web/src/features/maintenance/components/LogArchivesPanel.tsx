import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { Archive, ChevronDown, ChevronRight, Download, RotateCcw, Trash2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  type LogArchiveItemDto,
  type RestoreLogArchiveResponseDto,
  SERVER_LOG_KIND_VALUES,
} from '@aegis/api-contracts';
import { Button, Confirmation, formatFileSize, showToast } from '@aegis/ui';
import { notifyApiError, serverQueryKeys } from '@aegis/web/core';

import { triggerBlobDownload } from '../../logs/logs.helpers';

export interface LogArchivesPanelProps {
  serverId: string;
  archives: readonly LogArchiveItemDto[];
}

function restoreDescription(t: TFunction, result: RestoreLogArchiveResponseDto): string {
  if (result.restoredFiles === 0) {
    return t('maintenance.logRetention.archives.restoreAllSkipped');
  }
  const [first, second] = result.restoredFolders;
  const folder = second ? 'both' : (first ?? 'profiles');
  const counts = {
    restored: result.restoredFiles,
    size: formatFileSize(result.restoredBytes),
    folders: t(`maintenance.logRetention.archives.folders.${folder}`),
  };
  return result.skippedExisting > 0
    ? t('maintenance.logRetention.archives.restoreSuccessWithSkipped', {
        ...counts,
        skipped: result.skippedExisting,
      })
    : t('maintenance.logRetention.archives.restoreSuccessSummary', counts);
}

function showRestoreResult(t: TFunction, result: RestoreLogArchiveResponseDto): void {
  const failed = result.errors.length;
  if (failed === 0) {
    showToast({
      type: 'success',
      title: t('maintenance.logRetention.archives.restoreSuccessTitle'),
      description: restoreDescription(t, result),
    });
    return;
  }
  const nothingRestored = result.restoredFiles === 0 && result.skippedExisting === 0;
  showToast({
    type: nothingRestored ? 'danger' : 'warning',
    title: nothingRestored
      ? t('maintenance.logRetention.archives.restoreErrorTitle')
      : t('maintenance.logRetention.archives.restorePartialTitle'),
    description: t('maintenance.logRetention.archives.restorePartial', {
      restored: result.restoredFiles,
      skipped: result.skippedExisting,
      failed,
    }),
  });
}

export function LogArchivesPanel({ serverId, archives }: LogArchivesPanelProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const restoreMutation = useMutation({
    mutationFn: (fileName: string) => apiClient.servers.restoreLogArchive(serverId, fileName),
    onSuccess: result => {
      setPendingRestore(null);
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logStorage(serverId) });
      void queryClient.invalidateQueries({
        queryKey: ['servers', 'logs', serverId, 'cleanup-preview'],
      });
      for (const kind of SERVER_LOG_KIND_VALUES) {
        void queryClient.invalidateQueries({
          queryKey: serverQueryKeys.logFiles(serverId, kind),
        });
      }

      showRestoreResult(t, result);
    },
    onError: err => {
      notifyApiError(err, t('maintenance.logRetention.archives.restoreErrorTitle'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (fileName: string) => apiClient.servers.deleteLogArchive(serverId, fileName),
    onSuccess: () => {
      setPendingDelete(null);
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logArchives(serverId) });
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logStorage(serverId) });
      showToast({
        type: 'success',
        title: t('maintenance.logRetention.archives.deleteSuccessTitle'),
      });
    },
    onError: err => {
      notifyApiError(err, t('maintenance.logRetention.archives.deleteErrorTitle'));
    },
  });

  const handleDownload = async (fileName: string) => {
    setDownloadingFile(fileName);
    try {
      const { blob, fileName: resolvedName } = await apiClient.servers.downloadLogArchive(
        serverId,
        fileName,
      );
      triggerBlobDownload(blob, resolvedName);
    } catch (err) {
      notifyApiError(err, t('maintenance.logRetention.archives.downloadErrorTitle'));
    } finally {
      setDownloadingFile(null);
    }
  };

  return (
    <div className="border-t border-[var(--color-border)] pt-4">
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        className="flex items-center gap-2 text-sm font-medium text-[var(--color-text-main)] hover:text-[var(--color-primary)]"
        aria-expanded={expanded}
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        )}
        <Archive className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
        <span>{t('maintenance.logRetention.archives.toggle', { count: archives.length })}</span>
      </button>

      {expanded && (
        <div className="mt-3">
          {archives.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">
              {t('maintenance.logRetention.archives.empty')}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs font-medium text-[var(--color-text-muted)]">
                  <tr>
                    <th className="px-3 py-2">{t('maintenance.logRetention.archives.fileCol')}</th>
                    <th className="px-3 py-2">{t('maintenance.logRetention.archives.dateCol')}</th>
                    <th className="px-3 py-2 text-right">
                      {t('maintenance.logRetention.archives.filesCol')}
                    </th>
                    <th className="px-3 py-2 text-right">
                      {t('maintenance.logRetention.archives.sizeCol')}
                    </th>
                    <th className="px-3 py-2 text-right">
                      {t('maintenance.logRetention.archives.actionsCol')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {archives.map(archive => (
                    <tr key={archive.fileName}>
                      <td className="px-3 py-2 font-mono text-xs text-[var(--color-text-main)]">
                        {archive.fileName}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-[var(--color-text-secondary)]">
                        {archive.date}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--color-text-secondary)]">
                        {archive.fileCount ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--color-text-secondary)]">
                        {formatFileSize(archive.sizeBytes)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            leftIcon={RotateCcw}
                            onClick={() => setPendingRestore(archive.fileName)}
                          >
                            {t('maintenance.logRetention.archives.restore')}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            leftIcon={Download}
                            isLoading={downloadingFile === archive.fileName}
                            onClick={() => void handleDownload(archive.fileName)}
                          >
                            {t('maintenance.logRetention.archives.download')}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            destructive
                            leftIcon={Trash2}
                            onClick={() => setPendingDelete(archive.fileName)}
                          >
                            {t('maintenance.logRetention.archives.delete')}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {pendingRestore && (
        <Confirmation
          variant="primary"
          title={t('maintenance.logRetention.archives.confirmRestoreTitle', {
            fileName: pendingRestore,
          })}
          description={t('maintenance.logRetention.archives.confirmRestoreDescription')}
          confirmLabel={t('maintenance.logRetention.archives.confirmRestore')}
          isLoading={restoreMutation.isPending}
          onCancel={() => setPendingRestore(null)}
          onConfirm={() => restoreMutation.mutate(pendingRestore)}
        />
      )}

      {pendingDelete && (
        <Confirmation
          variant="danger"
          title={t('maintenance.logRetention.archives.confirmDeleteTitle', {
            fileName: pendingDelete,
          })}
          description={t('maintenance.logRetention.archives.confirmDeleteDescription')}
          confirmLabel={t('maintenance.logRetention.archives.confirmDelete')}
          isLoading={deleteMutation.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => deleteMutation.mutate(pendingDelete)}
        />
      )}
    </div>
  );
}
