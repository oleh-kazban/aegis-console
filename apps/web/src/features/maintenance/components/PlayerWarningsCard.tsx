import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import {
  PLAYER_WARNING_MINUTE_MAX,
  PLAYER_WARNING_MINUTE_MIN,
  type ServerDetailDto,
  type UpdateServerDto,
} from '@aegis/api-contracts';
import { Card, TagInput } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';
import {
  i18n,
  notifyApiError,
  notifySuccess,
  serverQueries,
  serverQueryKeys,
  useEditableForm,
} from '@aegis/web/core';

import { toWarningTag, warningTagError } from '../warning-minutes.utils';

interface PlayerWarningsValues extends Record<string, unknown> {
  playerWarningMinutes: number[];
}

function toWarningsPayload(values: PlayerWarningsValues): UpdateServerDto {
  return { playerWarningMinutes: values.playerWarningMinutes };
}

interface PlayerWarningsFormProps {
  detail: ServerDetailDto;
}

function PlayerWarningsForm({ detail }: PlayerWarningsFormProps) {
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

  // Only an edit is held, so an untouched field follows the refetched server detail.
  const [minutesDraft, setMinutesDraft] = useState<number[]>();
  const playerWarningMinutes = minutesDraft ?? detail.playerWarningMinutes;

  const updateMutation = useMutation({
    mutationFn: (payload: UpdateServerDto) => apiClient.servers.update(detail.id, payload),
    onSuccess: (updatedServer, sent) => {
      queryClient.setQueryData(serverQueryKeys.detail(detail.id), updatedServer);
      // Cancels a refetch that started before the save and would bring the old values back.
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.detail(detail.id) });
      notifySuccess('SERVER_UPDATED', { name: updatedServer.name });
      markSaved();
      // An edit made while the request was in flight stays.
      setMinutesDraft(draft =>
        draft?.join() === sent.playerWarningMinutes?.join() ? undefined : draft,
      );
    },
    onError: err => {
      if (!(mountedRef.current && reportServerErrors(err))) {
        notifyApiError(err, i18n.t('maintenance.playerWarnings.saveErrorTitle'));
      }
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const { registerForm, hasChanges, errors, handleSubmit, reportServerErrors, markSaved } =
    useEditableForm({
      values: { playerWarningMinutes },
      baseline: { playerWarningMinutes: detail.playerWarningMinutes },
      toPayload: toWarningsPayload,
      validate: () => ({}),
      isPending: updateMutation.isPending,
    });

  const submitValidForm = () => {
    if (updateMutation.isPending || inFlightRef.current) return;
    inFlightRef.current = true;
    updateMutation.mutate(toWarningsPayload({ playerWarningMinutes }));
  };

  return (
    <form ref={registerForm} onSubmit={event => handleSubmit(event, submitValidForm)} noValidate>
      <Card
        id="player-warnings"
        title={t('maintenance.playerWarnings.title')}
        subtitle={t('maintenance.playerWarnings.subtitle')}
        actions={
          <SaveButton type="submit" hasChanges={hasChanges} isPending={updateMutation.isPending}>
            {t('maintenance.playerWarnings.saveButton')}
          </SaveButton>
        }
      >
        <TagInput
          id="server-player-warning-minutes"
          label={t('maintenance.playerWarnings.warningsLabel')}
          helperText={t('maintenance.playerWarnings.warningsHint')}
          value={playerWarningMinutes.map(String)}
          error={errors.playerWarningMinutes}
          transformTag={toWarningTag}
          validateTag={tag =>
            warningTagError(tag, {
              min: PLAYER_WARNING_MINUTE_MIN,
              max: PLAYER_WARNING_MINUTE_MAX,
            })
          }
          addOnBlur
          onChange={tags => {
            const next = tags.map(Number).sort((a, b) => b - a);
            // While a save is in flight `detail` is out of date, so every edit is kept.
            const isSaved =
              !updateMutation.isPending && next.join() === detail.playerWarningMinutes.join();
            setMinutesDraft(isSaved ? undefined : next);
          }}
        />
      </Card>
    </form>
  );
}

interface PlayerWarningsCardProps {
  serverId: string;
}

/**
 * Shutdown & restart countdown warning times (DSM-00367) on the Maintenance page.
 */
export function PlayerWarningsCard({ serverId }: PlayerWarningsCardProps) {
  const { t } = useTranslation();
  const detail = useQuery(serverQueries.detail(serverId));

  if (!detail.data) {
    return (
      <Card
        title={t('maintenance.playerWarnings.title')}
        subtitle={t('maintenance.playerWarnings.subtitle')}
      >
        <div className="h-20 animate-pulse rounded-lg bg-[var(--color-surface-subtle)]" />
      </Card>
    );
  }

  return <PlayerWarningsForm key={detail.data.id} detail={detail.data} />;
}
