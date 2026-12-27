import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import { type BackgroundTaskDto, COMMITTED_TASK_PHASES } from '@aegis/api-contracts';
import { Button, Notice, ProgressBar } from '@aegis/ui';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { focusParentOnRemove } from '../../core/realtime/focus-parent-on-remove';
import { TASKS_QUERY_KEY } from '../../core/realtime/task-progress.realtime';

import { CANCELLED, type FileTaskKind } from './useFileTask';

const PHASES = [
  'unpacking',
  'scanning',
  'archiving',
  'verifying',
  'replacing',
  'deleting',
] as const;

/** Progress of a backup, restore or wipe, with Cancel while it can still be cancelled. */
export function FileTaskNotice({
  task,
  focusCancel = false,
}: {
  task: BackgroundTaskDto;
  /** For a task started from this page: the button that opened it is now disabled. */
  focusCancel?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  const cancelMutation = useMutation({
    mutationFn: (taskId: string) => apiClient.tasks.cancel(taskId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      notifySuccess(CANCELLED[task.kind as FileTaskKind]);
    },
    onError: err => notifyApiError(err, t('shell.tasks.cancelFailed')),
  });

  const buttonRef = useCallback((node: HTMLButtonElement | null) => {
    cancelRef.current = node;
    return focusParentOnRemove(node);
  }, []);

  useEffect(() => {
    if (!focusCancel) return;
    // After the closing dialog has returned focus to its opener.
    const timer = setTimeout(() => cancelRef.current?.focus());
    return () => clearTimeout(timer);
  }, [focusCancel]);

  const phase = PHASES.find(name => name === task.progress.phase);
  let title = t(`backups.phase.${phase ?? 'scanning'}`);
  if (!phase && task.kind === 'server_restore') title = t('backups.running.restore');
  if (!phase && task.kind === 'server_wipe') title = t('backups.running.wipe');

  return (
    <div tabIndex={-1}>
      <Notice variant="info" title={title}>
        <div className="space-y-2 pt-1">
          <ProgressBar
            value={task.progress.percent ?? 0}
            indeterminate={task.progress.percent === null}
            size="sm"
            active
            showValue={task.progress.percent !== null}
            aria-label={title}
          />
          {!COMMITTED_TASK_PHASES.includes(task.progress.phase) && (
            <Button
              ref={buttonRef}
              variant="secondary"
              isLoading={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate(task.id)}
            >
              {t('common.actions.cancel')}
            </Button>
          )}
        </div>
      </Notice>
    </div>
  );
}
