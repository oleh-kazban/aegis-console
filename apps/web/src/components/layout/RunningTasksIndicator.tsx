import { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { QueryClientContext, useMutation, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import { Button, Loader, ProgressBar } from '@aegis/ui';
import { notifyApiError } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../core/realtime/task-progress.realtime';

function RunningTasksIndicatorInner() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const { data } = useQuery({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => apiClient.tasks.list(),
    staleTime: 30_000,
  });

  const cancelMutation = useMutation({
    mutationFn: (taskId: string) => apiClient.tasks.cancel(taskId),
    onError: err => notifyApiError(err, t('shell.tasks.cancelFailed')),
  });

  const runningTasks = (data?.tasks ?? []).filter(task => task.state === 'running');
  if (runningTasks.length === 0) {
    return null;
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        aria-label={t('shell.tasks.indicatorLabel', { count: runningTasks.length })}
        className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-text-main)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
      >
        <Loader size="sm" />
        <span className="tabular-nums">
          {t('shell.tasks.runningCount', { count: runningTasks.length })}
        </span>
      </button>

      {open && (
        <div
          role="region"
          aria-label={t('shell.tasks.panelTitle')}
          className="absolute right-0 mt-2 w-80 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-lg z-40 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--color-text-main)]">
              {t('shell.tasks.panelTitle')}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('common.actions.close')}
              className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-main)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-2.5">
            {runningTasks.map(task => (
              <div
                key={task.id}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--color-text-main)] truncate">
                      {task.label}
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)] truncate">
                      {task.message ?? task.progress.phase}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    isLoading={cancelMutation.isPending && cancelMutation.variables === task.id}
                    onClick={() => cancelMutation.mutate(task.id)}
                  >
                    {t('common.actions.cancel')}
                  </Button>
                </div>
                <ProgressBar
                  value={task.progress.percent ?? 0}
                  size="sm"
                  showValue={task.progress.percent !== null}
                  aria-label={task.label}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Header pill showing active background SteamCMD tasks with progress and cancel (DSM-00339). */
export function RunningTasksIndicator() {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient) return null;
  return <RunningTasksIndicatorInner />;
}
