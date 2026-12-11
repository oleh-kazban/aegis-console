import { type MouseEvent, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { OctagonX } from 'lucide-react';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import { Button, Confirmation } from '@aegis/ui';

import { useForceStop } from '../useForceStop';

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
  const forceStop = useForceStop(server);
  const { blocker, isInert } = forceStop;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (isInert) {
      event.preventDefault();
      return;
    }
    forceStop.open();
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

      {forceStop.confirmOpen && (
        <Confirmation
          title={t('maintenance.forceStop.confirmTitle', { name: server.name })}
          description={t('maintenance.forceStop.confirmDescription')}
          variant="danger"
          confirmLabel={t('maintenance.forceStop.button')}
          cancelLabel={t('maintenance.forceStop.keepRunning')}
          isLoading={forceStop.isPending}
          onConfirm={forceStop.confirm}
          onCancel={forceStop.close}
        />
      )}
    </>
  );
}
