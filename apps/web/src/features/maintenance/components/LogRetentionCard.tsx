import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import {
  LOG_ARCHIVE_RETENTION_MAX_DAYS,
  LOG_ARCHIVE_RETENTION_MIN_DAYS,
  LOG_HOT_RETENTION_MAX_DAYS,
  LOG_HOT_RETENTION_MIN_DAYS,
  LOG_MAX_CRASH_DUMPS_MAX,
  LOG_MAX_CRASH_DUMPS_MIN,
  type LogRetentionPolicyDto,
  type UpdateLogRetentionPolicyDto,
} from '@aegis/api-contracts';
import { Button, Card, EmptyState, Input, showToast, Toggle, useDebounce } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';
import { notifyApiError, serverQueries, serverQueryKeys, useEditableForm } from '@aegis/web/core';

import { LogArchivesPanel } from './LogArchivesPanel';
import {
  type LogRetentionFormValues,
  MAX_ARCHIVE_MIB,
  MIN_ARCHIVE_MIB,
  toComparablePayload,
  toFormValues,
  toRetentionPayload,
  validateRetention,
} from './logRetentionForm';
import { LogRetentionRunButton } from './LogRetentionRunButton';
import { LogRetentionRunStatus } from './LogRetentionRunStatus';
import { LogRetentionStorageSummary } from './LogRetentionStorageSummary';

/**
 * Brings the card to the top once, when the URL hash names it (the `/logs` storage badge). The
 * router scrolls before the data has loaded, so this waits until the page stops fetching.
 */
function useScrollToCard(ready: boolean) {
  const isFetching = useIsFetching();
  const doneRef = useRef(false);
  useEffect(() => {
    if (doneRef.current || !ready || isFetching > 0) return;
    doneRef.current = true;
    if (window.location.hash !== '#log-retention') return;
    document.getElementById('log-retention-enabled')?.focus({ preventScroll: true });
    document.getElementById('log-retention')?.scrollIntoView?.({ block: 'start' });
  }, [ready, isFetching]);
}

interface LogRetentionFormProps {
  serverId: string;
  policy: LogRetentionPolicyDto;
}

function LogRetentionForm({ serverId, policy }: LogRetentionFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const baseline = useMemo(() => toFormValues(policy), [policy]);
  const [draft, setDraft] = useState<LogRetentionFormValues | null>(null);
  const values = draft ?? baseline;

  const validate = (next: LogRetentionFormValues) => validateRetention(next, t);
  const storageQuery = useQuery(serverQueries.logStorage(serverId));
  const archivesQuery = useQuery(serverQueries.logArchives(serverId));

  const isDraftValid = Object.keys(validate(values)).length === 0;
  const previewPayload = useMemo(
    () => (isDraftValid ? toRetentionPayload(values) : null),
    [isDraftValid, values],
  );
  const debouncedPreviewPayload = useDebounce(previewPayload, 250);

  const previewQuery = useQuery({
    queryKey: ['servers', 'logs', serverId, 'cleanup-preview', debouncedPreviewPayload],
    queryFn: () =>
      apiClient.servers.previewLogCleanup(serverId, debouncedPreviewPayload ?? undefined),
    enabled: Boolean(debouncedPreviewPayload),
    staleTime: 10_000,
    meta: { suppressErrorToast: true },
  });

  useScrollToCard(storageQuery.isFetched && archivesQuery.isFetched && previewQuery.isFetched);

  const saveMutation = useMutation({
    mutationFn: (payload: UpdateLogRetentionPolicyDto) =>
      apiClient.servers.updateLogRetention(serverId, payload),
    onSuccess: updated => {
      queryClient.setQueryData(serverQueryKeys.logRetention(serverId), updated);
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.logRetention(serverId) });
      showToast({
        type: 'success',
        title: t('maintenance.logRetention.savedToastTitle'),
      });
      markSaved();
      setDraft(null);
    },
    onError: err => {
      if (!(mountedRef.current && reportServerErrors(err))) {
        notifyApiError(err, t('maintenance.logRetention.saveErrorTitle'));
      }
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const { registerForm, hasChanges, errors, handleSubmit, reportServerErrors, markSaved } =
    useEditableForm({
      values,
      baseline,
      toPayload: toComparablePayload,
      validate,
      isPending: saveMutation.isPending,
    });

  const patchValues = (partial: Partial<LogRetentionFormValues>) => {
    setDraft(prev => ({ ...(prev ?? baseline), ...partial }));
  };

  const submitValidForm = () => {
    if (saveMutation.isPending || inFlightRef.current) return;
    inFlightRef.current = true;
    saveMutation.mutate(toRetentionPayload(values));
  };

  const toggleArchive = (archiveEnabled: boolean) => {
    // Invalid text in a field that gets hidden would block Save with no visible error.
    const invalid = archiveEnabled ? {} : validate(values);
    patchValues({
      archiveEnabled,
      ...(invalid.archiveRetentionDays && { archiveRetentionDays: baseline.archiveRetentionDays }),
      ...(invalid.maxArchiveMb && { maxArchiveMb: baseline.maxArchiveMb }),
    });
  };

  let archives = null;
  if (archivesQuery.data) {
    archives = <LogArchivesPanel serverId={serverId} archives={archivesQuery.data.archives} />;
  } else if (archivesQuery.errorUpdateCount > 0) {
    archives = (
      <EmptyState
        variant="dashed"
        compact
        className="max-w-none!"
        title={t('maintenance.logRetention.archives.loadError')}
        action={
          <Button
            type="button"
            isLoading={archivesQuery.isFetching}
            onClick={() => void archivesQuery.refetch()}
          >
            {t('common.actions.retry')}
          </Button>
        }
      />
    );
  }

  return (
    <form ref={registerForm} onSubmit={event => handleSubmit(event, submitValidForm)} noValidate>
      <Card
        id="log-retention"
        // Keeps the heading below the sticky header when scrolled to.
        className="scroll-mt-20 lg:scroll-mt-24"
        title={t('maintenance.logRetention.title')}
        subtitle={t('maintenance.logRetention.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <LogRetentionRunButton
              serverId={serverId}
              disabled={saveMutation.isPending}
              hasChanges={hasChanges}
            />
            <SaveButton type="submit" hasChanges={hasChanges} isPending={saveMutation.isPending}>
              {t('maintenance.logRetention.saveButton')}
            </SaveButton>
          </div>
        }
      >
        <div className="space-y-6">
          {storageQuery.data && <LogRetentionStorageSummary storage={storageQuery.data} />}

          <div className="space-y-4">
            <Toggle
              id="log-retention-enabled"
              label={t('maintenance.logRetention.fields.enabledLabel')}
              description={t('maintenance.logRetention.fields.enabledHint')}
              checked={values.enabled}
              onChange={event => patchValues({ enabled: event.target.checked })}
            />

            {values.enabled && (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 sm:grid-cols-2">
                <Toggle
                  id="log-retention-run-on-stop"
                  label={t('maintenance.logRetention.fields.runOnStopLabel')}
                  checked={values.runOnStop}
                  onChange={event => patchValues({ runOnStop: event.target.checked })}
                />
                <Toggle
                  id="log-retention-daily-sweep"
                  label={t('maintenance.logRetention.fields.dailySweepLabel')}
                  checked={values.dailySweepEnabled}
                  onChange={event => patchValues({ dailySweepEnabled: event.target.checked })}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Input
                  id="log-retention-hot-days"
                  type="number"
                  min={LOG_HOT_RETENTION_MIN_DAYS}
                  max={LOG_HOT_RETENTION_MAX_DAYS}
                  label={t('maintenance.logRetention.fields.hotDaysLabel')}
                  value={values.hotRetentionDays}
                  error={errors.hotRetentionDays}
                  onChange={event => patchValues({ hotRetentionDays: event.target.value })}
                />
                {!errors.hotRetentionDays && (
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {t('maintenance.logRetention.fields.hotDaysHint')}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <Input
                  id="log-retention-max-dumps"
                  type="number"
                  min={LOG_MAX_CRASH_DUMPS_MIN}
                  max={LOG_MAX_CRASH_DUMPS_MAX}
                  label={t('maintenance.logRetention.fields.maxDumpsLabel')}
                  value={values.maxCrashDumps}
                  error={errors.maxCrashDumps}
                  onChange={event => patchValues({ maxCrashDumps: event.target.value })}
                />
                {!errors.maxCrashDumps && (
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {t('maintenance.logRetention.fields.maxDumpsHint')}
                  </p>
                )}
              </div>
            </div>

            <Toggle
              id="log-retention-archive-enabled"
              label={t('maintenance.logRetention.fields.archiveEnabledLabel')}
              description={t('maintenance.logRetention.fields.archiveEnabledHint')}
              checked={values.archiveEnabled}
              onChange={event => toggleArchive(event.target.checked)}
            />

            {values.archiveEnabled && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <Input
                    id="log-retention-archive-days"
                    type="number"
                    min={LOG_ARCHIVE_RETENTION_MIN_DAYS}
                    max={LOG_ARCHIVE_RETENTION_MAX_DAYS}
                    label={t('maintenance.logRetention.fields.archiveDaysLabel')}
                    value={values.archiveRetentionDays}
                    error={errors.archiveRetentionDays}
                    onChange={event => patchValues({ archiveRetentionDays: event.target.value })}
                  />
                  {!errors.archiveRetentionDays && (
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {t('maintenance.logRetention.fields.archiveDaysHint')}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Input
                    id="log-retention-max-archive-mb"
                    type="number"
                    min={MIN_ARCHIVE_MIB}
                    max={MAX_ARCHIVE_MIB}
                    label={t('maintenance.logRetention.fields.maxArchiveMbLabel')}
                    value={values.maxArchiveMb}
                    error={errors.maxArchiveMb}
                    onChange={event => patchValues({ maxArchiveMb: event.target.value })}
                  />
                  {!errors.maxArchiveMb && (
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {t('maintenance.logRetention.fields.maxArchiveMbHint')}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <LogRetentionRunStatus policy={policy} preview={previewQuery.data} />

          {archives}
        </div>
      </Card>
    </form>
  );
}

export interface LogRetentionCardProps {
  serverId: string;
}

/** Per-server DayZ log rotation, archiving, and crash-dump retention card on `/maintenance` (DSM-00387). */
export function LogRetentionCard({ serverId }: LogRetentionCardProps) {
  const { t } = useTranslation();
  const policyQuery = useQuery(serverQueries.logRetention(serverId));

  if (!policyQuery.data) {
    // A retry of a failed first load is pending again; keeping the error keeps focus on Retry.
    const failed = policyQuery.errorUpdateCount > 0;
    return (
      <Card
        id="log-retention"
        title={t('maintenance.logRetention.title')}
        subtitle={t('maintenance.logRetention.subtitle')}
      >
        {failed ? (
          <EmptyState
            variant="dashed"
            compact
            className="max-w-none!"
            title={t('maintenance.logRetention.policyLoadError')}
            action={
              <Button isLoading={policyQuery.isFetching} onClick={() => void policyQuery.refetch()}>
                {t('common.actions.retry')}
              </Button>
            }
          />
        ) : (
          <div className="h-32 animate-pulse rounded-lg bg-[var(--color-surface-subtle)]" />
        )}
      </Card>
    );
  }

  return <LogRetentionForm key={serverId} serverId={serverId} policy={policyQuery.data} />;
}
