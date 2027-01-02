import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { UpdateServerDto } from '@aegis/api-contracts';
import { Button, Card, EmptyState, Toggle } from '@aegis/ui';
import {
  i18n,
  notifyApiError,
  notifySuccess,
  serverQueries,
  serverQueryKeys,
} from '@aegis/web/core';

type Setting = 'autoRestart' | 'startWithAegis';

interface SettingToggleProps {
  serverId: string;
  setting: Setting;
  id: string;
  label: string;
  description: string;
  value: boolean;
}

/** A switch that saves only its own setting at once. */
function SettingToggle({ serverId, setting, id, label, description, value }: SettingToggleProps) {
  const queryClient = useQueryClient();
  const inFlightRef = useRef(false);
  const detailKey = serverQueryKeys.detail(serverId);

  const mutation = useMutation({
    mutationFn: (checked: boolean) =>
      apiClient.servers.update(serverId, { [setting]: checked } satisfies UpdateServerDto),
    onSuccess: updated => {
      queryClient.setQueryData(detailKey, updated);
      // Cancels a refetch that started before the save and would bring the old value back.
      void queryClient.invalidateQueries({ queryKey: detailKey });
      notifySuccess('SERVER_UPDATED', { name: updated.name });
    },
    onError: err => {
      notifyApiError(err, i18n.t('maintenance.unattendedRunning.saveErrorTitle'));
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  // Not disabled while saving: a disabled switch would drop keyboard focus.
  const handleToggle = (checked: boolean) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    mutation.mutate(checked);
  };

  return (
    <Toggle
      id={id}
      label={label}
      description={description}
      checked={mutation.isPending ? mutation.variables : value}
      onChange={event => handleToggle(event.target.checked)}
    />
  );
}

/** Auto-restart and start with Aegis (DSM-00417/00418) on the Maintenance page. */
export function UnattendedRunningCard({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const detail = useQuery(serverQueries.detail(serverId));

  let content;
  if (detail.data) {
    content = (
      <div className="space-y-4">
        <SettingToggle
          serverId={serverId}
          setting="autoRestart"
          id="server-auto-restart"
          label={t('maintenance.unattendedRunning.autoRestartLabel')}
          description={t('maintenance.unattendedRunning.autoRestartDescription')}
          value={detail.data.autoRestart}
        />
        <SettingToggle
          serverId={serverId}
          setting="startWithAegis"
          id="server-start-with-aegis"
          label={t('maintenance.unattendedRunning.startWithAegisLabel')}
          description={t('maintenance.unattendedRunning.startWithAegisDescription')}
          value={detail.data.startWithAegis}
        />
      </div>
    );
  } else if (detail.errorUpdateCount > 0) {
    // A retry of a failed first load is pending again; keeping the error keeps focus on Retry.
    content = (
      <EmptyState
        variant="dashed"
        compact
        className="max-w-none!"
        title={t('maintenance.unattendedRunning.loadError')}
        action={
          <Button isLoading={detail.isFetching} onClick={() => void detail.refetch()}>
            {t('common.actions.retry')}
          </Button>
        }
      />
    );
  } else {
    content = <div className="h-20 animate-pulse rounded-lg bg-[var(--color-surface-subtle)]" />;
  }

  return (
    <Card
      title={t('maintenance.unattendedRunning.title')}
      subtitle={t('maintenance.unattendedRunning.subtitle')}
    >
      {content}
    </Card>
  );
}
