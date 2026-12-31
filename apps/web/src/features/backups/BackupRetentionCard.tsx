import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import { SERVER_BACKUP_KEEP_LAST_MAX, SERVER_BACKUP_KEEP_LAST_MIN } from '@aegis/api-contracts';
import { Button, Card, EmptyState, Input, Toggle } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';
import { i18n, notifyApiError, notifySuccess, useEditableForm } from '@aegis/web/core';

import { backupsQueryKeys } from './backups.queries';

interface RetentionValues extends Record<string, unknown> {
  on: boolean;
  /** As typed, so "on with an empty field" stays different from "off". */
  keepLast: string;
}

function toValues(keepLast: number | null): RetentionValues {
  return { on: keepLast !== null, keepLast: keepLast === null ? '' : String(keepLast) };
}

function toRetentionPayload({ on, keepLast }: RetentionValues) {
  return on ? keepLast.trim() : null;
}

function isInRange(text: string): boolean {
  const value = Number(text);
  return (
    /^\d+$/.test(text.trim()) &&
    value >= SERVER_BACKUP_KEEP_LAST_MIN &&
    value <= SERVER_BACKUP_KEEP_LAST_MAX
  );
}

function RetentionForm({ serverId, saved }: { serverId: string; saved: number | null }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const hintId = useId();
  const inFlightRef = useRef(false);

  // Only an edit is held, so an untouched form follows the refetched setting.
  const [draft, setDraft] = useState<RetentionValues>();
  const values = draft ?? toValues(saved);

  const saveMutation = useMutation({
    mutationFn: (sent: RetentionValues) =>
      apiClient.backups.setRetention(serverId, sent.on ? Number(sent.keepLast) : null),
    onSuccess: async (_result, sent) => {
      notifySuccess('BACKUP_RETENTION_SAVED');
      await queryClient.invalidateQueries({ queryKey: backupsQueryKeys.list(serverId) });
      markSaved();
      // An edit made while the request was in flight stays.
      setDraft(current => (current === sent ? undefined : current));
    },
    onError: err => {
      if (!reportServerErrors(err)) {
        notifyApiError(err, i18n.t('backups.retention.saveErrorTitle'));
      }
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const { registerForm, hasChanges, errors, handleSubmit, reportServerErrors, markSaved } =
    useEditableForm<RetentionValues>({
      values,
      baseline: toValues(saved),
      toPayload: toRetentionPayload,
      validate: ({ on, keepLast }): Record<string, string> =>
        on && !isInRange(keepLast) ? { keepLast: t('backups.retention.errorRange') } : {},
      isPending: saveMutation.isPending,
    });

  const submit = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    saveMutation.mutate(values);
  };

  return (
    <form ref={registerForm} onSubmit={event => handleSubmit(event, submit)} noValidate>
      <Card
        title={t('backups.retention.title')}
        subtitle={t('backups.retention.subtitle')}
        actions={
          <SaveButton type="submit" hasChanges={hasChanges} isPending={saveMutation.isPending}>
            {t('backups.retention.save')}
          </SaveButton>
        }
      >
        <div className="space-y-3">
          <Toggle
            label={t('backups.retention.toggle')}
            checked={values.on}
            aria-describedby={values.on ? undefined : hintId}
            onChange={event => setDraft({ ...values, on: event.target.checked })}
          />
          {values.on && (
            <Input
              type="number"
              inputMode="numeric"
              min={SERVER_BACKUP_KEEP_LAST_MIN}
              max={SERVER_BACKUP_KEEP_LAST_MAX}
              step={1}
              label={t('backups.retention.countLabel')}
              containerClassName="w-40"
              value={values.keepLast}
              error={errors.keepLast}
              aria-describedby={hintId}
              onChange={event => setDraft({ ...values, keepLast: event.target.value })}
            />
          )}
          <p id={hintId} className="text-form-hint text-[var(--color-text-secondary)]">
            {t(values.on ? 'backups.retention.hint' : 'backups.retention.offHint')}
          </p>
        </div>
      </Card>
    </form>
  );
}

/** "Keep only the latest N backups" of a server (DSM-00220). */
export function BackupRetentionCard({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const backups = useQuery({
    queryKey: backupsQueryKeys.list(serverId),
    queryFn: () => apiClient.backups.list(serverId),
    meta: { suppressErrorToast: true },
  });

  if (backups.data) {
    return <RetentionForm serverId={serverId} saved={backups.data.keepLast} />;
  }

  return (
    <Card title={t('backups.retention.title')} subtitle={t('backups.retention.subtitle')}>
      {backups.isError ? (
        <EmptyState
          variant="dashed"
          compact
          className="max-w-none!"
          title={t('backups.retention.loadError')}
          action={
            <Button isLoading={backups.isFetching} onClick={() => void backups.refetch()}>
              {t('backups.retry')}
            </Button>
          }
        />
      ) : (
        <div className="h-20 animate-pulse rounded-lg bg-[var(--color-surface-subtle)]" />
      )}
    </Card>
  );
}
