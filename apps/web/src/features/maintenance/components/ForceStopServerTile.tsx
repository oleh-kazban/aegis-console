import { type MouseEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { OctagonX } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';
import { Button, Confirmation } from '@aegis/ui';

import { getForceStopBlocker } from '../maintenance.utils';
import { useServerLifecycleAction } from '../useServerLifecycleAction';

import { LifecycleActionTile } from './LifecycleActionTile';

export interface ForceStopServerTileProps {
  server: ServerSummaryDto;
}

/**
 * Force-stop control (DSM-00170): kills the process tree without the RCON save flush, so it
 * always asks first. Inert (focusable, with the reason) when nothing is running.
 */
export function ForceStopServerTile({ server }: ForceStopServerTileProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const forceStop = useServerLifecycleAction({
    serverId: server.id,
    request: id => apiClient.servers.forceStop(id),
    successCode: 'SERVER_FORCE_STOPPED',
    errorTitle: t('maintenance.forceStop.errorTitle'),
  });

  const blocker = getForceStopBlocker(server.status);
  const isInert = blocker !== null || forceStop.isPending;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (isInert) {
      event.preventDefault();
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirm = () => {
    forceStop.run(undefined, { onSuccess: () => setConfirmOpen(false) });
  };

  return (
    <>
      <LifecycleActionTile
        title={t('maintenance.forceStop.title')}
        description={t('maintenance.forceStop.description')}
        hint={blocker}
        hintId={hintId}
        action={
          <Button
            variant="secondary"
            destructive
            leftIcon={OctagonX}
            isLoading={forceStop.isPending}
            aria-disabled={isInert || undefined}
            aria-describedby={blocker ? hintId : undefined}
            onClick={handleClick}
          >
            {t('maintenance.forceStop.button')}
          </Button>
        }
      />

      {/* Closes by itself if the server stops on its own while the dialog is open. */}
      {confirmOpen && !blocker && (
        <Confirmation
          title={t('maintenance.forceStop.confirmTitle', { name: server.name })}
          description={t('maintenance.forceStop.confirmDescription')}
          variant="danger"
          confirmLabel={t('maintenance.forceStop.button')}
          cancelLabel={t('maintenance.forceStop.keepRunning')}
          isLoading={forceStop.isPending}
          onConfirm={handleConfirm}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
    </>
  );
}
