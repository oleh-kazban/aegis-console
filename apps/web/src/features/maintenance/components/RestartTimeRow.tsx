import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation } from '@tanstack/react-query';
import { Clock, Trash2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { RestartScheduleDto } from '@aegis/api-contracts';
import { Button, Tag, Toggle } from '@aegis/ui';
import { i18n, notifyApiError, notifySuccess } from '@aegis/web/core';

interface RestartTimeRowProps {
  slot: RestartScheduleDto;
  isNext: boolean;
  /** The text that explains the backup switch. */
  backupHintId: string;
  /** Reloads the list; the switch stays busy until it has. */
  onChanged: () => Promise<void>;
  onDelete: () => void;
}

export function RestartTimeRow({
  slot,
  isNext,
  backupHintId,
  onChanged,
  onDelete,
}: RestartTimeRowProps) {
  const { t } = useTranslation();
  const inFlightRef = useRef(false);

  const toggleMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      apiClient.restartSchedules.update(slot.serverId, slot.id, { enabled }),
    onSuccess: updated => {
      const code = updated.enabled ? 'RESTART_SCHEDULE_ENABLED' : 'RESTART_SCHEDULE_DISABLED';
      notifySuccess(code, { time: updated.timeOfDay });
      return onChanged();
    },
    onError: err => {
      notifyApiError(err, i18n.t('maintenance.scheduledRestarts.updateErrorTitle'));
      return onChanged();
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  // Not disabled while saving: a disabled switch would drop keyboard focus.
  const handleToggle = (enabled: boolean) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    toggleMutation.mutate(enabled);
  };

  const backupInFlightRef = useRef(false);
  const backupMutation = useMutation({
    mutationFn: (backup: boolean) =>
      apiClient.restartSchedules.update(slot.serverId, slot.id, { backup }),
    onSuccess: updated => {
      const code = updated.backup
        ? 'RESTART_SCHEDULE_BACKUP_ENABLED'
        : 'RESTART_SCHEDULE_BACKUP_DISABLED';
      notifySuccess(code, { time: updated.timeOfDay });
      return onChanged();
    },
    onError: err => {
      notifyApiError(err, i18n.t('maintenance.scheduledRestarts.updateErrorTitle'));
      return onChanged();
    },
    onSettled: () => {
      backupInFlightRef.current = false;
    },
  });

  const handleBackup = (backup: boolean) => {
    if (backupInFlightRef.current) return;
    backupInFlightRef.current = true;
    backupMutation.mutate(backup);
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <Clock className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
        <span
          className={`font-mono text-sm font-semibold tabular-nums ${
            slot.enabled
              ? 'text-[var(--color-text-main)]'
              : 'text-[var(--color-text-muted)] line-through'
          }`}
        >
          {slot.timeOfDay}
        </span>
        <Tag color="default">{t('maintenance.scheduledRestarts.dailyTag')}</Tag>
        {isNext && <Tag color="primary">{t('maintenance.scheduledRestarts.nextTag')}</Tag>}
        {!slot.enabled && <Tag color="default">{t('maintenance.scheduledRestarts.pausedTag')}</Tag>}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-4">
        <Toggle
          label={t('maintenance.scheduledRestarts.backupLabel')}
          checked={backupMutation.isPending ? backupMutation.variables : slot.backup}
          onChange={event => handleBackup(event.target.checked)}
          aria-label={t('maintenance.scheduledRestarts.backupAria', { time: slot.timeOfDay })}
          aria-describedby={backupHintId}
        />
        <Toggle
          checked={toggleMutation.isPending ? toggleMutation.variables : slot.enabled}
          onChange={event => handleToggle(event.target.checked)}
          aria-label={t('maintenance.scheduledRestarts.toggleAria', { time: slot.timeOfDay })}
        />
        <Button
          variant="ghost"
          destructive
          icon={Trash2}
          aria-label={t('maintenance.scheduledRestarts.deleteAria', { time: slot.timeOfDay })}
          onClick={onDelete}
        />
      </div>
    </li>
  );
}
