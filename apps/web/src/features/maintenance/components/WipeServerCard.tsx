import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import { isServerActiveStatus, type ServerSummaryDto } from '@aegis/api-contracts';
import { Button, Card, KeywordConfirmation } from '@aegis/ui';
import { FileTaskNotice, useFileTask } from '@aegis/web/components';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../../core/realtime/task-progress.realtime';

export function WipeServerCard({
  server,
}: {
  server: Pick<ServerSummaryDto, 'id' | 'name' | 'status'>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const reasonId = useId();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [startedTaskId, setStartedTaskId] = useState<string>();

  const task = useFileTask(server.id);
  const isActive = isServerActiveStatus(server.status);

  const wipeMutation = useMutation({
    mutationFn: () => apiClient.backups.wipe(server.id),
    onSuccess: ({ task: started }) => {
      setStartedTaskId(started.id);
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      notifySuccess('WIPE_STARTED');
    },
    onError: err => notifyApiError(err, t('maintenance.wipe.failed')),
    onSettled: () => setIsConfirmOpen(false),
  });

  let reason = t('maintenance.wipe.hint');
  if (isActive) reason = t('maintenance.wipe.stopRequired');
  else if (task) reason = t('maintenance.wipe.busy');

  return (
    <Card title={t('maintenance.wipe.title')} subtitle={t('maintenance.wipe.subtitle')}>
      <div className="space-y-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id={reasonId} className="text-xs text-[var(--color-text-muted)]">
            {reason}
          </p>
          <Button
            variant="primary"
            destructive
            leftIcon={Trash2}
            disabled={isActive || Boolean(task)}
            aria-describedby={reasonId}
            onClick={() => setIsConfirmOpen(true)}
          >
            {t('maintenance.wipe.action')}
          </Button>
        </div>

        {task?.kind === 'server_wipe' && (
          <FileTaskNotice task={task} focusCancel={task.id === startedTaskId} />
        )}
      </div>

      {isConfirmOpen && (
        <KeywordConfirmation
          variant="danger"
          keyword="CONFIRM_WIPE"
          title={t('maintenance.wipe.confirmTitle', { name: server.name })}
          description={
            <span className="block space-y-2">
              <span className="block">{t('maintenance.wipe.deletes')}</span>
              <span className="block">{t('maintenance.wipe.keeps')}</span>
              <span className="block">{t('maintenance.wipe.safety')}</span>
            </span>
          }
          confirmLabel={t('maintenance.wipe.action')}
          isLoading={wipeMutation.isPending}
          onCancel={() => setIsConfirmOpen(false)}
          onConfirm={() => wipeMutation.mutate()}
        />
      )}
    </Card>
  );
}
