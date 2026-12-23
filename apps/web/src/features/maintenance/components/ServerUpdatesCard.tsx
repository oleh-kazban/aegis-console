import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw, ShieldCheck } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  isServerActiveStatus,
  type ServerSummaryDto,
  type ServerUpdateMode,
  type ServerUpdateStatus,
} from '@aegis/api-contracts';
import { Button, Card, Confirmation, Notice, ProgressBar, showToast, Tag } from '@aegis/ui';
import { notifyApiError } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../../core/realtime/task-progress.realtime';
import { useSteamCmdHealth } from '../../steam';

const STATUS_TAG_COLOR: Record<ServerUpdateStatus, 'success' | 'warning' | 'default'> = {
  up_to_date: 'success',
  update_available: 'warning',
  unknown: 'default',
};

export function ServerUpdatesCard({
  server,
}: {
  server: Pick<ServerSummaryDto, 'id' | 'name' | 'status'>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { isReady: isSteamCmdReady } = useSteamCmdHealth();
  const [isVerifyConfirmOpen, setIsVerifyConfirmOpen] = useState(false);

  const isRunning = isServerActiveStatus(server.status);
  const queryKey = ['server-update-status', server.id] as const;

  const {
    data: updateStatus,
    isLoading,
    isFetching,
  } = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiClient.servers.getUpdateStatus(server.id, { signal }),
    staleTime: 5 * 60_000,
  });

  const { data: tasksData } = useQuery({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => apiClient.tasks.list(),
    staleTime: 30_000,
  });

  const activeUpdateTask = (tasksData?.tasks ?? []).find(
    task =>
      task.state === 'running' &&
      task.serverId === server.id &&
      (task.kind === 'server_update' || task.kind === 'server_verify'),
  );

  const checkMutation = useMutation({
    mutationFn: () => apiClient.servers.getUpdateStatus(server.id, { refresh: true }),
    onSuccess: data => {
      queryClient.setQueryData(queryKey, data);
      showToast.info(
        t('maintenance.updates.checkedTitle'),
        t(`maintenance.updates.status.${data.status}`),
      );
    },
    onError: err => notifyApiError(err, t('maintenance.updates.checkFailed')),
  });

  const triggerMutation = useMutation({
    mutationFn: (mode: ServerUpdateMode) => apiClient.servers.triggerUpdate(server.id, { mode }),
    onSuccess: (_res, mode) => {
      setIsVerifyConfirmOpen(false);
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      showToast.success(
        mode === 'verify'
          ? t('maintenance.updates.verifyStartedTitle')
          : t('maintenance.updates.updateStartedTitle'),
        t('maintenance.updates.taskStartedDescription'),
      );
    },
    onError: err => {
      setIsVerifyConfirmOpen(false);
      notifyApiError(err, t('maintenance.updates.actionFailed'));
    },
  });

  const actionsDisabled = isRunning || !isSteamCmdReady || Boolean(activeUpdateTask);
  let disabledTitle: string | undefined;
  if (!isSteamCmdReady) {
    disabledTitle = t('steam.health.unavailableTooltip');
  } else if (isRunning) {
    disabledTitle = t('maintenance.updates.stopRequired');
  }

  return (
    <Card title={t('maintenance.updates.title')} subtitle={t('maintenance.updates.subtitle')}>
      <div className="space-y-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {updateStatus ? (
              <Tag variant="subtle" color={STATUS_TAG_COLOR[updateStatus.status]}>
                {t(`maintenance.updates.status.${updateStatus.status}`)}
              </Tag>
            ) : (
              <span className="text-xs text-[var(--color-text-muted)]">
                {isLoading ? '…' : '—'}
              </span>
            )}
            {updateStatus && (
              <span className="font-mono text-xs text-[var(--color-text-secondary)]">
                {t('maintenance.updates.buildSummary', {
                  installed: updateStatus.installedBuildId ?? '—',
                  latest: updateStatus.latestBuildId ?? '—',
                  branch: updateStatus.branch,
                })}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              leftIcon={RefreshCw}
              isLoading={checkMutation.isPending || isFetching}
              disabled={!isSteamCmdReady || Boolean(activeUpdateTask)}
              title={!isSteamCmdReady ? t('steam.health.unavailableTooltip') : undefined}
              onClick={() => checkMutation.mutate()}
            >
              {t('maintenance.updates.checkAction')}
            </Button>
            <Button
              variant="primary"
              leftIcon={Download}
              disabled={actionsDisabled}
              isLoading={triggerMutation.isPending && triggerMutation.variables === 'update'}
              title={disabledTitle}
              onClick={() => triggerMutation.mutate('update')}
            >
              {t('maintenance.updates.updateAction')}
            </Button>
            <Button
              variant="secondary"
              leftIcon={ShieldCheck}
              disabled={actionsDisabled}
              isLoading={triggerMutation.isPending && triggerMutation.variables === 'verify'}
              title={disabledTitle}
              onClick={() => setIsVerifyConfirmOpen(true)}
            >
              {t('maintenance.updates.verifyAction')}
            </Button>
          </div>
        </div>

        {updateStatus?.reason && (
          <p className="text-xs text-[var(--color-text-muted)]">{updateStatus.reason}</p>
        )}

        {isRunning && (
          <p className="text-xs text-[var(--color-text-muted)]">
            {t('maintenance.updates.stopRequired')}
          </p>
        )}

        {activeUpdateTask && (
          <Notice variant="info" title={activeUpdateTask.label}>
            <div className="space-y-2 pt-1">
              <p className="text-xs text-[var(--color-text-secondary)]">
                {activeUpdateTask.message ?? activeUpdateTask.progress.phase}
              </p>
              <ProgressBar
                value={activeUpdateTask.progress.percent ?? 0}
                size="sm"
                showValue={activeUpdateTask.progress.percent !== null}
                aria-label={activeUpdateTask.label}
              />
            </div>
          </Notice>
        )}
      </div>

      {isVerifyConfirmOpen && (
        <Confirmation
          title={t('maintenance.updates.verifyConfirmTitle')}
          description={t('maintenance.updates.verifyConfirmDescription')}
          confirmLabel={t('maintenance.updates.verifyAction')}
          cancelLabel={t('common.actions.cancel')}
          isLoading={triggerMutation.isPending}
          onConfirm={() => triggerMutation.mutate('verify')}
          onCancel={() => setIsVerifyConfirmOpen(false)}
        />
      )}
    </Card>
  );
}
