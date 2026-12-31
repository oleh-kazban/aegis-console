import { type MouseEvent, useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Bell, CalendarClock, Plus } from 'lucide-react';

import { apiClient, ApiError } from '@aegis/api-client';
import type { RestartScheduleDto, RestartScheduleListResponseDto } from '@aegis/api-contracts';
import { Button, Card, Confirmation, EmptyState } from '@aegis/ui';
import {
  i18n,
  notifyApiError,
  notifySuccess,
  serverQueries,
  serverQueryKeys,
} from '@aegis/web/core';

import { useNow } from '../useNow';

import { AddRestartTimeForm } from './AddRestartTimeForm';
import { RestartTimeRow } from './RestartTimeRow';

/** Date (`YYYY-MM-DD`) and time (`HH:MM`) of `at` on the host's clock; null for a zone unknown here. */
function getHostDateTime(at: number, timeZone: string) {
  try {
    return {
      date: new Intl.DateTimeFormat('en-CA', { timeZone }).format(at),
      time: new Intl.DateTimeFormat('en-GB', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(at),
    };
  } catch {
    return null;
  }
}

/** The "Next scheduled restart" line, on the host's clock; a dash until the list has loaded. */
function getNextRunText(data: RestartScheduleListResponseDto | undefined, now: number): string {
  if (!data) {
    return '—';
  }
  const { hostTimeZone: timeZone, nextRunAt } = data;
  const hostNow = getHostDateTime(now, timeZone);
  if (!hostNow) {
    return i18n.t('maintenance.scheduledRestarts.nextRunUnknown');
  }
  const nextRun = nextRunAt ? getHostDateTime(Date.parse(nextRunAt), timeZone) : null;
  if (!nextRunAt || !nextRun) {
    return i18n.t('maintenance.scheduledRestarts.noActiveSchedules', { timeZone });
  }

  const values = { time: nextRun.time, timeZone };
  const daysAhead = (Date.parse(nextRun.date) - Date.parse(hostNow.date)) / 86_400_000;
  if (daysAhead <= 0) {
    return i18n.t('maintenance.scheduledRestarts.nextRunToday', values);
  }
  if (daysAhead === 1) {
    return i18n.t('maintenance.scheduledRestarts.nextRunTomorrow', values);
  }
  // A cancelled or skipped run can push the next one past tomorrow.
  const date = new Intl.DateTimeFormat(i18n.language, {
    timeZone,
    day: 'numeric',
    month: 'short',
  }).format(Date.parse(nextRunAt));
  return i18n.t('maintenance.scheduledRestarts.nextRunLater', { ...values, date });
}

/** Scrolls to the warning times card on the same page and focuses its input. */
function goToWarningTimes(event: MouseEvent) {
  event.preventDefault();
  document.getElementById('server-player-warning-minutes')?.focus({ preventScroll: true });
  document.getElementById('player-warnings')?.scrollIntoView({ block: 'start' });
}

/** Daily restart times of a server (DSM-00240) on the Maintenance page. */
export function ScheduledRestartsCard({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [isAdding, setIsAdding] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<RestartScheduleDto | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const focusAddButtonRef = useRef(false);
  const deleteInFlightRef = useRef(false);
  const backupHintId = useId();
  const detail = useQuery(serverQueries.detail(serverId));
  const schedules = useQuery(serverQueries.restartSchedules(serverId));
  const now = useNow(true);

  const slots = schedules.data?.schedules;
  const timeZone = schedules.data?.hostTimeZone;
  const nextRunAt = schedules.data?.nextRunAt;
  const warningMinutes = detail.data?.playerWarningMinutes;

  const reload = () =>
    queryClient.invalidateQueries({ queryKey: serverQueryKeys.restartSchedules(serverId) });

  const deleteMutation = useMutation({
    mutationFn: (slot: RestartScheduleDto) => apiClient.restartSchedules.delete(serverId, slot.id),
    onSuccess: async (_result, slot) => {
      notifySuccess('RESTART_SCHEDULE_DELETED', { time: slot.timeOfDay });
      await reload();
      focusAddButtonRef.current = true;
    },
    onError: async err => {
      notifyApiError(err, i18n.t('maintenance.scheduledRestarts.deleteErrorTitle'));
      await reload();
      // Already deleted elsewhere: the reload removed the dialog's opener.
      if (err instanceof ApiError && err.errorCode === 'RESTART_SCHEDULE_NOT_FOUND') {
        focusAddButtonRef.current = true;
      }
    },
    onSettled: () => {
      deleteInFlightRef.current = false;
      setPendingDelete(null);
    },
  });

  // The deleted row took the dialog's opener with it. An effect, because the page is inert until
  // the dialog has unmounted.
  useEffect(() => {
    if (!pendingDelete && focusAddButtonRef.current) {
      focusAddButtonRef.current = false;
      addButtonRef.current?.focus();
    }
  }, [pendingDelete]);

  const closeAddForm = () => {
    setIsAdding(false);
    addButtonRef.current?.focus();
  };

  const nextRun = timeZone && nextRunAt ? getHostDateTime(Date.parse(nextRunAt), timeZone) : null;
  const nextRunText = getNextRunText(schedules.data, now);

  const warningsLink = (
    <a
      href="#player-warnings"
      onClick={goToWarningTimes}
      className="rounded text-[var(--color-primary)] underline focus-visible:focus-ring"
    />
  );

  let list;
  // A retry of a failed first load is pending again; keeping the error keeps focus on Retry.
  if (schedules.isPending && schedules.errorUpdateCount === 0) {
    list = <div className="h-40 animate-pulse rounded-lg bg-[var(--color-surface-subtle)]" />;
  } else if (!slots) {
    list = (
      <EmptyState
        variant="dashed"
        compact
        className="max-w-none!"
        title={t('maintenance.scheduledRestarts.loadError')}
        action={
          <Button isLoading={schedules.isFetching} onClick={() => void schedules.refetch()}>
            {t('common.actions.retry')}
          </Button>
        }
      />
    );
  } else if (slots.length === 0) {
    list = (
      <EmptyState
        variant="dashed"
        compact
        className="max-w-none!"
        title={t('maintenance.scheduledRestarts.empty')}
      />
    );
  } else {
    list = (
      <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
        {slots.map(slot => (
          <RestartTimeRow
            key={slot.id}
            slot={slot}
            // shortcut: matched by wall-clock time, so a run moved by a DST gap gets no tag.
            isNext={slot.enabled && slot.timeOfDay === nextRun?.time}
            backupHintId={backupHintId}
            onChanged={reload}
            onDelete={() => setPendingDelete(slot)}
          />
        ))}
      </ul>
    );
  }

  return (
    <Card
      title={t('maintenance.scheduledRestarts.title')}
      subtitle={t('maintenance.scheduledRestarts.subtitle')}
      actions={
        <Button
          ref={addButtonRef}
          variant="primary"
          leftIcon={Plus}
          onClick={() => setIsAdding(open => !open)}
          disabled={!slots}
          aria-expanded={isAdding}
        >
          {t('maintenance.scheduledRestarts.addButton')}
        </Button>
      }
      footer={t('maintenance.scheduledRestarts.footer')}
    >
      <div className="space-y-4">
        {/* Next scheduled run summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <CalendarClock
              className="h-4 w-4 shrink-0 text-[var(--color-primary)]"
              aria-hidden="true"
            />
            <div>
              <span className="text-[var(--color-text-secondary)]">
                {t('maintenance.scheduledRestarts.nextRunLabel')}{' '}
              </span>
              <span className="font-semibold tabular-nums text-[var(--color-text-main)]">
                {nextRunText}
              </span>
            </div>
          </div>

          {warningMinutes && (
            <div className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
              <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {warningMinutes.length > 0 ? (
                  <Trans
                    i18nKey="maintenance.scheduledRestarts.warningsSummary"
                    values={{ list: warningMinutes.join(', '), last: 1 }}
                    components={{ anchor: warningsLink }}
                  />
                ) : (
                  <Trans
                    i18nKey="maintenance.scheduledRestarts.warningsSummaryFinal"
                    components={{ anchor: warningsLink }}
                  />
                )}
              </span>
            </div>
          )}
        </div>

        {isAdding && (
          <AddRestartTimeForm
            serverId={serverId}
            onChanged={reload}
            onSaved={closeAddForm}
            onCancel={closeAddForm}
          />
        )}

        {slots && slots.length > 0 && (
          <p id={backupHintId} className="text-xs text-[var(--color-text-muted)]">
            <Trans
              i18nKey="maintenance.scheduledRestarts.backupHint"
              components={{
                anchor: (
                  <Link
                    to="/settings/backups"
                    className="rounded text-[var(--color-primary)] underline focus-visible:focus-ring"
                  />
                ),
              }}
            />
          </p>
        )}

        {list}
      </div>

      {pendingDelete && (
        <Confirmation
          variant="danger"
          title={t('maintenance.scheduledRestarts.confirmDeleteTitle', {
            time: pendingDelete.timeOfDay,
          })}
          description={t('maintenance.scheduledRestarts.confirmDeleteDescription', {
            time: pendingDelete.timeOfDay,
          })}
          confirmLabel={t('maintenance.scheduledRestarts.confirmDelete')}
          isLoading={deleteMutation.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            if (deleteInFlightRef.current) return;
            deleteInFlightRef.current = true;
            deleteMutation.mutate(pendingDelete);
          }}
        />
      )}
    </Card>
  );
}
