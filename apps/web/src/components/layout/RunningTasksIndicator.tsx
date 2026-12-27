import { useContext, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { QueryClientContext, useMutation, useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { X } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import { type BackgroundTaskDto, COMMITTED_TASK_PHASES } from '@aegis/api-contracts';
import { Button, Loader, ProgressBar } from '@aegis/ui';
import { findCurrentItem, notifyApiError, useNow } from '@aegis/web/core';

import { focusParentOnRemove } from '../../core/realtime/focus-parent-on-remove';
import { TASKS_QUERY_KEY } from '../../core/realtime/task-progress.realtime';

import { CurrentModLine } from './CurrentModLine';
import { TaskStageSummary } from './TaskStageSummary';

function pillLabel(t: TFunction, tasks: BackgroundTaskDto[]) {
  const { currentIndex, totalItems } = tasks[0]?.progress ?? {};
  if (tasks.length === 1 && currentIndex && totalItems) {
    return (
      <>
        <span className="hidden sm:inline truncate max-w-64">
          {t('shell.tasks.downloadingProgress', { current: currentIndex, total: totalItems })}
        </span>
        <span className="sm:hidden">
          {t('shell.tasks.pillCompact', { current: currentIndex, total: totalItems })}
        </span>
      </>
    );
  }
  return t('shell.tasks.runningCount', { count: tasks.length });
}

function RunningTasksIndicatorInner() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const pillRef = useRef<HTMLButtonElement>(null);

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
  const now = useNow(
    1000,
    open && runningTasks.some(task => findCurrentItem(task.progress.items) !== undefined),
  );
  if (runningTasks.length === 0) {
    return null;
  }

  return (
    <div
      role="presentation"
      className="relative"
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          pillRef.current?.focus();
        }
      }}
    >
      <button
        ref={pillRef}
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-text-main)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
      >
        <Loader size="sm" decorative />
        <span className="tabular-nums">{pillLabel(t, runningTasks)}</span>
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
                tabIndex={-1}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--color-text-main)] truncate">
                      {task.label}
                    </p>
                    <p
                      aria-live="polite"
                      aria-atomic="true"
                      className="text-xs text-[var(--color-text-muted)] truncate"
                    >
                      {task.message ?? task.progress.phase}
                    </p>
                  </div>
                  {!COMMITTED_TASK_PHASES.includes(task.progress.phase) && (
                    <Button
                      ref={focusParentOnRemove}
                      type="button"
                      variant="ghost"
                      isLoading={cancelMutation.isPending && cancelMutation.variables === task.id}
                      onClick={() => cancelMutation.mutate(task.id)}
                    >
                      {t('common.actions.cancel')}
                    </Button>
                  )}
                </div>
                <CurrentModLine task={task} now={now} />
                <ProgressBar
                  value={task.progress.percent ?? 0}
                  size="sm"
                  indeterminate={task.progress.percent === null}
                  active
                  showValue={task.progress.percent !== null}
                  ariaValueText={
                    task.progress.percent === null
                      ? undefined
                      : t('shell.tasks.progressActive', {
                          percent: Math.round(task.progress.percent),
                        })
                  }
                  aria-label={task.label}
                />
                <TaskStageSummary task={task} now={now} withList />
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
