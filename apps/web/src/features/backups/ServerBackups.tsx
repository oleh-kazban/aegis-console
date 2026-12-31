import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, DatabaseBackup, Download, RotateCcw, Trash2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import { isServerActiveStatus, type ServerSummaryDto } from '@aegis/api-contracts';
import {
  Button,
  Card,
  Checkbox,
  Confirmation,
  formatFileSize,
  KeywordConfirmation,
  Notice,
  Table,
  TableBody,
  TableBulkActions,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@aegis/ui';
import { FileTaskNotice, useFileTask } from '@aegis/web/components';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../core/realtime/task-progress.realtime';

import { backupsQueryKeys } from './backups.queries';

const REASONS = {
  manual: { key: 'manual', color: 'default' },
  pre_restore: { key: 'preRestore', color: 'info' },
  pre_wipe: { key: 'preWipe', color: 'warning' },
  pre_restart: { key: 'preRestart', color: 'primary' },
} as const;
const COLUMNS = 5;

/** Its own mutation, so only the clicked row shows progress. */
function DownloadButton({
  serverId,
  backupId,
  label,
}: {
  serverId: string;
  backupId: string;
  label: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const download = useMutation({
    mutationFn: () => apiClient.backups.createDownloadTicket(serverId, backupId),
    onSuccess: ({ ticket }) => {
      // The browser streams the file to disk; a blob would hold all of it in memory.
      const anchor = document.createElement('a');
      anchor.href = apiClient.backups.downloadUrl(serverId, backupId, ticket);
      anchor.download = backupId;
      anchor.click();
    },
    onError: err => {
      notifyApiError(err, t('backups.downloadFailed'));
      void queryClient.invalidateQueries({ queryKey: backupsQueryKeys.list(serverId) });
    },
  });

  return (
    <Button
      variant="ghost"
      icon={Download}
      aria-label={label}
      isLoading={download.isPending}
      onClick={() => download.mutate()}
    />
  );
}

export function ServerBackups({
  server,
}: {
  server: Pick<ServerSummaryDto, 'id' | 'name' | 'status'>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);
  const [pendingRestore, setPendingRestore] = useState<string | null>(null);
  const [startedTaskId, setStartedTaskId] = useState<string>();
  const hintId = useId();

  const backups = useQuery({
    queryKey: backupsQueryKeys.list(server.id),
    queryFn: () => apiClient.backups.list(server.id),
    // The notice below is the error text.
    meta: { suppressErrorToast: true },
  });

  const activeTask = useFileTask(server.id);

  const createMutation = useMutation({
    mutationFn: () => apiClient.backups.create(server.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      notifySuccess('BACKUP_STARTED');
    },
    onError: err => notifyApiError(err, t('backups.createFailed')),
  });

  const restoreMutation = useMutation({
    mutationFn: (backupId: string) => apiClient.backups.restore(server.id, backupId),
    onSuccess: ({ task }) => {
      setStartedTaskId(task.id);
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      notifySuccess('RESTORE_STARTED');
    },
    onError: err => notifyApiError(err, t('backups.restore.failed')),
    onSettled: () => setPendingRestore(null),
  });

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => apiClient.backups.remove(server.id, ids),
    onSuccess: ({ deleted }) => {
      setSelected(new Set());
      notifySuccess('BACKUPS_DELETED', { count: deleted });
    },
    onError: err => notifyApiError(err, t('backups.deleteFailed')),
    // Also after a failure: some of the archives may be gone.
    onSettled: () => {
      setPendingDelete(null);
      void queryClient.invalidateQueries({ queryKey: backupsQueryKeys.list(server.id) });
    },
  });

  const isActive = isServerActiveStatus(server.status);
  const rows = backups.data?.backups ?? [];
  // A row that left the list must not stay selected.
  const selectedIds = rows.filter(row => selected.has(row.id)).map(row => row.id);
  const allSelected = rows.length > 0 && selectedIds.length === rows.length;
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };
  // Absolute, to tell two backups apart in a label or a confirmation.
  const dateOf = (id: string) => {
    const createdAt = rows.find(row => row.id === id)?.createdAt;
    return createdAt ? new Date(createdAt).toLocaleString(document.documentElement.lang) : id;
  };

  const isSwapping = Boolean(activeTask) && activeTask?.kind !== 'server_backup';
  const isLocked = isActive || Boolean(activeTask);
  let hint = t('backups.sameHost');
  if (isSwapping) hint = t('backups.busy');
  else if (isActive) hint = t('backups.stopRequired');

  return (
    <Card title={server.name} subtitle={t('backups.cardSubtitle')}>
      <div className="space-y-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id={hintId} className="text-xs text-[var(--color-text-muted)]">
            {hint}
          </p>
          <Button
            variant="primary"
            leftIcon={DatabaseBackup}
            disabled={isLocked}
            aria-describedby={isLocked ? hintId : undefined}
            isLoading={createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {t('backups.createAction')}
          </Button>
        </div>

        {activeTask && (
          <FileTaskNotice task={activeTask} focusCancel={activeTask.id === startedTaskId} />
        )}

        {backups.isError ? (
          <Notice variant="danger" title={t('backups.loadFailed')}>
            <Button variant="secondary" onClick={() => void backups.refetch()}>
              {t('backups.retry')}
            </Button>
          </Notice>
        ) : (
          <div className="space-y-2">
            <TableBulkActions
              // Above the table: inside <table> the browser squeezes it into the first column.
              className="rounded-xl border-x"
              selectedCount={selectedIds.length}
              onClearSelection={() => setSelected(new Set())}
            >
              <Button
                variant="secondary"
                destructive
                leftIcon={Trash2}
                onClick={() => setPendingDelete(selectedIds)}
              >
                {t('backups.deleteSelected')}
              </Button>
            </TableBulkActions>
            <Table
              density="compact"
              // Narrower padding, so the delete button stays on a phone screen.
              className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2"
              aria-label={t('backups.tableLabel')}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label={t('backups.selectAll')}
                      checked={allSelected}
                      indeterminate={!allSelected && selectedIds.length > 0}
                      disabled={rows.length === 0}
                      onChange={() =>
                        setSelected(new Set(allSelected ? [] : rows.map(row => row.id)))
                      }
                    />
                  </TableHead>
                  <TableHead>{t('backups.dateColumn')}</TableHead>
                  <TableHead align="right">{t('backups.sizeColumn')}</TableHead>
                  <TableHead align="right" className="max-sm:hidden">
                    {t('backups.filesColumn')}
                  </TableHead>
                  <TableHead align="right">
                    <span className="sr-only">{t('backups.actionsColumn')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody isLoading={backups.isLoading} loadingColumns={COLUMNS}>
                {rows.length === 0 ? (
                  <TableEmpty
                    colSpan={COLUMNS}
                    icon={<Archive className="h-5 w-5" aria-hidden="true" />}
                    title={t('backups.emptyTitle')}
                    description={t('backups.emptyDescription')}
                  />
                ) : (
                  rows.map(backup => (
                    <TableRow key={backup.id}>
                      <TableCell>
                        <Checkbox
                          aria-label={t('backups.selectRow', { date: dateOf(backup.id) })}
                          checked={selected.has(backup.id)}
                          onChange={() => toggle(backup.id)}
                        />
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <span className="block">{dateOf(backup.id)}</span>
                        <Tag variant="subtle" color={REASONS[backup.reason].color}>
                          {t(`backups.kind.${REASONS[backup.reason].key}`)}
                        </Tag>
                      </TableCell>
                      <TableCell align="right" className="whitespace-nowrap tabular-nums">
                        {formatFileSize(backup.sizeBytes)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums max-sm:hidden">
                        {backup.fileCount ?? t('backups.unreadable')}
                      </TableCell>
                      <TableCell align="right" className="whitespace-nowrap">
                        <DownloadButton
                          serverId={server.id}
                          backupId={backup.id}
                          label={t('backups.downloadRow', { date: dateOf(backup.id) })}
                        />
                        <Button
                          variant="ghost"
                          icon={RotateCcw}
                          aria-label={t('backups.restoreRow', { date: dateOf(backup.id) })}
                          disabled={isLocked}
                          aria-describedby={isLocked ? hintId : undefined}
                          title={isLocked ? hint : undefined}
                          onClick={() => setPendingRestore(backup.id)}
                        />
                        <Button
                          variant="ghost"
                          destructive
                          icon={Trash2}
                          aria-label={t('backups.deleteRow', { date: dateOf(backup.id) })}
                          onClick={() => setPendingDelete([backup.id])}
                        />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {pendingRestore && (
        <KeywordConfirmation
          variant="danger"
          keyword="CONFIRM_RESTORE"
          title={t('backups.restore.title', { name: server.name, date: dateOf(pendingRestore) })}
          description={
            <span className="block space-y-2">
              <span className="block">{t('backups.restore.replaces')}</span>
              <span className="block">{t('backups.restore.removes')}</span>
              <span className="block">{t('backups.restore.safety')}</span>
            </span>
          }
          confirmLabel={t('backups.restore.confirm')}
          isLoading={restoreMutation.isPending}
          onCancel={() => setPendingRestore(null)}
          onConfirm={() => restoreMutation.mutate(pendingRestore)}
        />
      )}

      {pendingDelete && (
        <Confirmation
          variant="danger"
          title={
            pendingDelete.length === 1
              ? t('backups.deleteTitle', { date: dateOf(pendingDelete[0] ?? '') })
              : t('backups.deleteManyTitle', { count: pendingDelete.length })
          }
          description={t('backups.deleteDescription')}
          confirmLabel={t('backups.deleteConfirm')}
          isLoading={deleteMutation.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => deleteMutation.mutate(pendingDelete)}
        />
      )}
    </Card>
  );
}
