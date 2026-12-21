import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import { Button, Confirmation, formatFileSize, showToast } from '@aegis/ui';
import { notifyApiError, serverQueryKeys } from '@aegis/web/core';

export interface LogRetentionRunButtonProps {
  serverId: string;
  disabled: boolean;
  /** A run applies the saved policy, so unsaved edits block it. */
  hasChanges: boolean;
}

/** "Run cleanup now" with its confirmation and result toast. */
export function LogRetentionRunButton({
  serverId,
  disabled,
  hasChanges,
}: LogRetentionRunButtonProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  const runMutation = useMutation({
    mutationFn: () => apiClient.servers.runLogCleanup(serverId),
    onSuccess: summary => {
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logStorage(serverId) });
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logRetention(serverId) });
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logArchives(serverId) });
      void queryClient.invalidateQueries({
        queryKey: ['servers', 'logs', serverId, 'cleanup-preview'],
      });

      const nothingDone =
        summary.archivedFiles === 0 &&
        summary.deletedLogs === 0 &&
        summary.deletedDumps === 0 &&
        summary.deletedArchives === 0;

      if (summary.errors.length > 0) {
        showToast({
          type: 'warning',
          title: t('maintenance.logRetention.runSuccessTitle'),
          description: t('maintenance.logRetention.runPartialWarning', {
            count: summary.errors.length,
          }),
        });
      } else {
        showToast({
          type: 'success',
          title: t('maintenance.logRetention.runSuccessTitle'),
          description: nothingDone
            ? t('maintenance.logRetention.runNothingToDo')
            : t('maintenance.logRetention.runSuccessSummary', {
                archived: summary.archivedFiles,
                deleted: summary.deletedLogs - summary.archivedFiles,
                dumps: summary.deletedDumps,
                archives: summary.deletedArchives,
                size: formatFileSize(summary.reclaimedBytes),
              }),
        });
      }
    },
    onError: err => {
      // A failed run is stored too; the card shows its error.
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logRetention(serverId) });
      notifyApiError(err, t('maintenance.logRetention.runErrorTitle'));
    },
    onSettled: () => setConfirming(false),
  });

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        leftIcon={Sparkles}
        isLoading={runMutation.isPending}
        disabled={disabled || hasChanges}
        title={hasChanges ? t('maintenance.logRetention.runNeedsSave') : undefined}
        onClick={() => setConfirming(true)}
      >
        {runMutation.isPending
          ? t('maintenance.logRetention.runningButton')
          : t('maintenance.logRetention.runNowButton')}
      </Button>

      {confirming && (
        <Confirmation
          variant="danger"
          title={t('maintenance.logRetention.confirmRunTitle')}
          description={t('maintenance.logRetention.confirmRunDescription')}
          confirmLabel={t('maintenance.logRetention.confirmRun')}
          isLoading={runMutation.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => runMutation.mutate()}
        />
      )}
    </>
  );
}
