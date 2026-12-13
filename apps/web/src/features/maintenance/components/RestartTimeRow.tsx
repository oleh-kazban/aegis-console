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
  /** Reloads the list; the switch stays busy until it has. */
  onChanged: () => Promise<void>;
  onDelete: () => void;
}

export function RestartTimeRow({ slot, isNext, onChanged, onDelete }: RestartTimeRowProps) {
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

  return (
    <li className="flex items-center justify-between gap-4 px-4 py-3">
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

      <div className="flex shrink-0 items-center gap-3">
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
