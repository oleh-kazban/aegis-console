import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import { Button, TimePicker } from '@aegis/ui';
import { i18n, notifyApiError, notifySuccess, useEditableForm } from '@aegis/web/core';

interface NewRestartTimeValues extends Record<string, unknown> {
  timeOfDay: string | undefined;
}

interface AddRestartTimeFormProps {
  serverId: string;
  /** Reloads the list; the form stays busy until it has. */
  onChanged: () => Promise<void>;
  onSaved: () => void;
  onCancel: () => void;
}

export function AddRestartTimeForm({
  serverId,
  onChanged,
  onSaved,
  onCancel,
}: AddRestartTimeFormProps) {
  const { t } = useTranslation();
  const [timeOfDay, setTimeOfDay] = useState<string>();
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const createMutation = useMutation({
    mutationFn: (time: string) => apiClient.restartSchedules.create(serverId, { timeOfDay: time }),
    onSuccess: async created => {
      notifySuccess('RESTART_SCHEDULE_ADDED', { time: created.timeOfDay });
      await onChanged();
      if (mountedRef.current) onSaved();
    },
    onError: err => {
      if (!(mountedRef.current && reportServerErrors(err))) {
        notifyApiError(err, i18n.t('maintenance.scheduledRestarts.addErrorTitle'));
      }
      return onChanged();
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const { registerForm, errors, handleSubmit, reportServerErrors } =
    useEditableForm<NewRestartTimeValues>({
      values: { timeOfDay },
      baseline: null,
      validate: values =>
        values.timeOfDay ? {} : { timeOfDay: t('maintenance.scheduledRestarts.errorMissing') },
      isPending: createMutation.isPending,
    });

  const submitValidForm = () => {
    if (!timeOfDay || inFlightRef.current) return;
    inFlightRef.current = true;
    createMutation.mutate(timeOfDay);
  };

  return (
    <form
      ref={registerForm}
      onSubmit={event => handleSubmit(event, submitValidForm)}
      noValidate
      className="flex flex-wrap items-start gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
    >
      <TimePicker
        label={t('maintenance.scheduledRestarts.timeLabel')}
        value={timeOfDay}
        onChange={setTimeOfDay}
        error={errors.timeOfDay}
        minuteStep={5}
        containerClassName="w-40"
      />
      {/* mt-5.5 is the field label plus its gap: buttons stay level when an error shows. */}
      <div className="mt-5.5 flex items-center gap-2">
        <Button type="submit" variant="primary" isLoading={createMutation.isPending}>
          {t('maintenance.scheduledRestarts.saveTime')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t('maintenance.scheduledRestarts.cancelAdd')}
        </Button>
      </div>
    </form>
  );
}
