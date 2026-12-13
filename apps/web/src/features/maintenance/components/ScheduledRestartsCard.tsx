import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Bell, CalendarClock, Clock, Plus, Trash2 } from 'lucide-react';

import { Button, Card, Confirmation, EmptyState, Notice, Tag, TimePicker, Toggle } from '@aegis/ui';
import { serverQueries } from '@aegis/web/core';

import { useNow } from '../useNow';

interface DummyRestartSlot {
  id: string;
  timeOfDay: string;
  enabled: boolean;
}

const INITIAL_SLOTS: DummyRestartSlot[] = [
  { id: 'slot-1', timeOfDay: '00:00', enabled: true },
  { id: 'slot-2', timeOfDay: '06:00', enabled: true },
  { id: 'slot-3', timeOfDay: '12:00', enabled: true },
  { id: 'slot-4', timeOfDay: '18:00', enabled: true },
];

/** 'HH:MM' of `now` on the Aegis host's clock; null when the zone is missing or unknown here. */
function getHostClock(now: number, timeZone: string | undefined): string | null {
  if (!timeZone) {
    return null;
  }
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(now);
  } catch {
    return null;
  }
}

/** `slots` must be sorted by time. A time that is not later than `clock` runs tomorrow. */
function getNextRun(slots: DummyRestartSlot[], clock: string | null) {
  const enabled = slots.filter(slot => slot.enabled);
  if (clock === null || enabled.length === 0) {
    return null;
  }
  const today = enabled.find(slot => slot.timeOfDay > clock);
  return { slot: today ?? enabled[0], isTomorrow: !today };
}

/**
 * Scheduled Restarts preview card (DSM-00240 prototype): static/local-state UI layout on the
 * Maintenance page without backend persistence or scheduler bindings yet.
 */
export function ScheduledRestartsCard({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const [slots, setSlots] = useState<DummyRestartSlot[]>(INITIAL_SLOTS);
  const [isAdding, setIsAdding] = useState(false);
  const [draftTime, setDraftTime] = useState<string | undefined>(undefined);
  const [addError, setAddError] = useState<'errorMissing' | 'errorDuplicate' | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DummyRestartSlot | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const focusAddButtonRef = useRef(false);
  const detail = useQuery(serverQueries.detail(serverId));
  const timeZone = detail.data?.hostTimeZone;
  const warningMinutes = detail.data?.playerWarningMinutes;
  const clock = getHostClock(useNow(true), timeZone);
  const sortedSlots = [...slots].sort((a, b) => a.timeOfDay.localeCompare(b.timeOfDay));
  const nextRun = getNextRun(sortedSlots, clock);

  let nextRunText: string;
  if (detail.isPending) {
    nextRunText = '—';
  } else if (clock === null) {
    nextRunText = t('maintenance.scheduledRestarts.nextRunUnknown');
  } else if (!nextRun) {
    nextRunText = t('maintenance.scheduledRestarts.noActiveSchedules', { timeZone });
  } else {
    const key = nextRun.isTomorrow ? 'nextRunTomorrow' : 'nextRunToday';
    nextRunText = t(`maintenance.scheduledRestarts.${key}`, {
      time: nextRun.slot.timeOfDay,
      timeZone,
    });
  }

  const setFormOpen = (open: boolean) => {
    setIsAdding(open);
    setDraftTime(undefined);
    setAddError(null);
  };

  const handleDraftChange = (time: string | undefined) => {
    setDraftTime(time);
    setAddError(null);
  };

  const handleAddSlot = () => {
    if (!draftTime) {
      setAddError('errorMissing');
      return;
    }
    if (slots.some(slot => slot.timeOfDay === draftTime)) {
      setAddError('errorDuplicate');
      return;
    }
    setSlots(prev => [...prev, { id: `slot-${Date.now()}`, timeOfDay: draftTime, enabled: true }]);
    setFormOpen(false);
  };

  const handleToggleSlot = (id: string, enabled: boolean) => {
    setSlots(prev => prev.map(slot => (slot.id === id ? { ...slot, enabled } : slot)));
  };

  const handleRemoveSlot = (id: string) => {
    focusAddButtonRef.current = true;
    setSlots(prev => prev.filter(slot => slot.id !== id));
  };

  // The deleted row took the dialog's opener with it. An effect, because the page is inert until
  // the dialog has unmounted.
  useEffect(() => {
    if (focusAddButtonRef.current) {
      focusAddButtonRef.current = false;
      addButtonRef.current?.focus();
    }
  }, [slots]);

  return (
    <Card
      title={t('maintenance.scheduledRestarts.title')}
      subtitle={t('maintenance.scheduledRestarts.subtitle')}
      actions={
        <Button
          ref={addButtonRef}
          variant="primary"
          leftIcon={Plus}
          onClick={() => setFormOpen(!isAdding)}
          aria-expanded={isAdding}
        >
          {t('maintenance.scheduledRestarts.addButton')}
        </Button>
      }
      footer={t('maintenance.scheduledRestarts.footer')}
    >
      <div className="space-y-4">
        <Notice variant="info" title={t('maintenance.scheduledRestarts.previewTitle')}>
          {t('maintenance.scheduledRestarts.previewBody')}
        </Notice>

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
                {warningMinutes.length > 0
                  ? t('maintenance.scheduledRestarts.warningsSummary', {
                      list: warningMinutes.join(', '),
                      last: 1,
                    })
                  : t('maintenance.scheduledRestarts.warningsSummaryFinal')}
              </span>
            </div>
          )}
        </div>

        {/* Inline add form */}
        {isAdding && (
          <div className="flex flex-wrap items-start gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
            <TimePicker
              label={t('maintenance.scheduledRestarts.timeLabel')}
              value={draftTime}
              onChange={handleDraftChange}
              error={
                addError
                  ? t(`maintenance.scheduledRestarts.${addError}`, { time: draftTime })
                  : undefined
              }
              minuteStep={5}
              containerClassName="w-40"
            />
            {/* mt-5.5 is the field label plus its gap: buttons stay level when an error shows. */}
            <div className="mt-5.5 flex items-center gap-2">
              <Button variant="primary" onClick={handleAddSlot}>
                {t('maintenance.scheduledRestarts.saveTime')}
              </Button>
              <Button variant="ghost" onClick={() => setFormOpen(false)}>
                {t('maintenance.scheduledRestarts.cancelAdd')}
              </Button>
            </div>
          </div>
        )}

        {/* Daily restart times list */}
        {sortedSlots.length === 0 ? (
          <EmptyState
            variant="dashed"
            compact
            className="max-w-none!"
            title={t('maintenance.scheduledRestarts.empty')}
          />
        ) : (
          <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
            {sortedSlots.map(slot => {
              const isNext = nextRun?.slot.id === slot.id;
              return (
                <li key={slot.id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <Clock
                      className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]"
                      aria-hidden="true"
                    />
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
                    {isNext && (
                      <Tag color="primary">{t('maintenance.scheduledRestarts.nextTag')}</Tag>
                    )}
                    {!slot.enabled && (
                      <Tag color="default">{t('maintenance.scheduledRestarts.pausedTag')}</Tag>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <Toggle
                      checked={slot.enabled}
                      onChange={event => handleToggleSlot(slot.id, event.target.checked)}
                      aria-label={t('maintenance.scheduledRestarts.toggleAria', {
                        time: slot.timeOfDay,
                      })}
                    />
                    <Button
                      variant="ghost"
                      destructive
                      icon={Trash2}
                      aria-label={t('maintenance.scheduledRestarts.deleteAria', {
                        time: slot.timeOfDay,
                      })}
                      onClick={() => setPendingDelete(slot)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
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
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            handleRemoveSlot(pendingDelete.id);
            setPendingDelete(null);
          }}
        />
      )}
    </Card>
  );
}
