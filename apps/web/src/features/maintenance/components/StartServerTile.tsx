import { type MouseEvent, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Play } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';
import { serverQueries } from '@aegis/web/core';

import { getStartBlocker } from '../maintenance.utils';
import { useServerLifecycleAction } from '../useServerLifecycleAction';

import { LifecycleActionTile } from './LifecycleActionTile';

/** How often the edit lock / launch readiness is re-read while the page is open. */
const READINESS_REFRESH_MS = 15_000;

export interface StartServerTileProps {
  server: ServerSummaryDto;
}

/**
 * Start control (DSM-00169). When starting is impossible the button stays focusable but inert
 * (`aria-disabled`) and says why as visible text above it.
 */
export function StartServerTile({ server }: StartServerTileProps) {
  const { t } = useTranslation();
  const hintId = useId();

  const readiness = useQuery({
    ...serverQueries.launchCommand(server.id),
    refetchInterval: READINESS_REFRESH_MS,
  });

  const start = useServerLifecycleAction({
    serverId: server.id,
    request: id => apiClient.servers.start(id),
    successCode: 'SERVER_START_REQUESTED',
    errorTitle: t('maintenance.start.errorTitle'),
  });

  const blocker = getStartBlocker({
    status: server.status,
    preview: readiness.data,
    previewFailed: readiness.isError,
  });
  const isInert = blocker !== null || start.isPending;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (isInert) {
      event.preventDefault();
      return;
    }
    start.run();
  };

  return (
    <LifecycleActionTile
      title={t('maintenance.start.title')}
      description={t('maintenance.start.description')}
      hint={blocker}
      hintId={hintId}
      action={
        <Button
          variant="primary"
          leftIcon={Play}
          isLoading={start.isPending}
          aria-disabled={isInert || undefined}
          aria-describedby={blocker ? hintId : undefined}
          onClick={handleClick}
        >
          {t('maintenance.start.button')}
        </Button>
      }
    />
  );
}
