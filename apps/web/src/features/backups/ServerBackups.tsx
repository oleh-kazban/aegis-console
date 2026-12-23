import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, DatabaseBackup, Trash2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import { isServerActiveStatus, type ServerSummaryDto } from '@aegis/api-contracts';
import {
  Button,
  Card,
  Checkbox,
  Confirmation,
  formatFileSize,
  Notice,
  ProgressBar,
  Table,
  TableBody,
  TableBulkActions,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@aegis/ui';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../core/realtime/task-progress.realtime';

import { backupsQueryKeys } from './backups.queries';

const PHASES = ['scanning', 'archiving', 'verifying'] as const;
const COLUMNS = 5;

export function ServerBackups({
  server,
}: {
  server: Pick<ServerSummaryDto, 'id' | 'name' | 'status'>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);

  const backups = useQuery({
    queryKey: backupsQueryKeys.list(server.id),
    queryFn: () => apiClient.backups.list(server.id),
    // The notice below is the error text.
    meta: { suppressErrorToast: true },
  });

  const { data: tasksData } = useQuery({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => apiClient.tasks.list(),
    staleTime: 30_000,
  });
  const activeTask = tasksData?.tasks.find(
    task =>
      task.state === 'running' && task.kind === 'server_backup' && task.serverId === server.id,
  );
  const phase = PHASES.find(name => name === activeTask?.progress.phase) ?? 'scanning';

  const createMutation = useMutation({
    mutationFn: () => apiClient.backups.create(server.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      notifySuccess('BACKUP_STARTED');
    },
    onError: err => notifyApiError(err, t('backups.createFailed')),
  });

  const cancelMutation = useMutation({
    mutationFn: (taskId: string) => apiClient.tasks.cancel(taskId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      notifySuccess('BACKUP_CANCELLED');
    },
    onError: err => notifyApiError(err, t('shell.tasks.cancelFailed')),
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

  return (
    <Card title={server.name} subtitle={t('backups.cardSubtitle')}>
      <div className="space-y-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--color-text-muted)]">
            {isActive ? t('backups.stopRequired') : t('backups.sameHost')}
          </p>
          <Button
            variant="primary"
            leftIcon={DatabaseBackup}
            disabled={isActive || Boolean(activeTask)}
            isLoading={createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {t('backups.createAction')}
          </Button>
        </div>

        {activeTask && (
          <Notice variant="info" title={t(`backups.phase.${phase}`)}>
            <div className="space-y-2 pt-1">
              <ProgressBar
                value={activeTask.progress.percent ?? 0}
                size="sm"
                active
                showValue
                aria-label={t(`backups.phase.${phase}`)}
              />
              <Button
                variant="secondary"
                isLoading={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(activeTask.id)}
              >
                {t('common.actions.cancel')}
              </Button>
            </div>
          </Notice>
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
                  <TableHead align="right">{t('backups.filesColumn')}</TableHead>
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
                      <TableCell className="tabular-nums">{dateOf(backup.id)}</TableCell>
                      <TableCell align="right" className="whitespace-nowrap tabular-nums">
                        {formatFileSize(backup.sizeBytes)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {backup.fileCount ?? t('backups.unreadable')}
                      </TableCell>
                      <TableCell align="right">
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
