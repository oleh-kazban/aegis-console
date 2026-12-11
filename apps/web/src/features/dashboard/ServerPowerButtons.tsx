import { useTranslation } from 'react-i18next';

import { OctagonX, Play } from 'lucide-react';

import { SERVER_STATUS, type ServerSummaryDto } from '@aegis/api-contracts';
import { Button, Confirmation } from '@aegis/ui';

import { StopServerDialog, useForceStop, useGracefulStop, useStartServer } from '../maintenance';

type GracefulButtonProps = { kind: 'stop' | 'restart'; server: ServerSummaryDto };

/** Opens the same dialog as the Maintenance page, so players always get the warning choice. */
function GracefulButton({ kind, server }: GracefulButtonProps) {
  const { t } = useTranslation();
  const stop = useGracefulStop(kind, server);

  return (
    <>
      <Button
        variant="secondary"
        leftIcon={stop.copy.icon}
        isLoading={stop.isPending}
        aria-disabled={stop.isInert || undefined}
        title={stop.blocker ?? undefined}
        onClick={() => !stop.isInert && stop.openDialog()}
      >
        {t(`maintenance.${kind}.button`)}
      </Button>
      {stop.dialogProps && <StopServerDialog {...stop.dialogProps} />}
    </>
  );
}

function StartButton({ server }: { server: ServerSummaryDto }) {
  const { t } = useTranslation();
  const start = useStartServer(server);

  return (
    <Button
      variant="primary"
      leftIcon={Play}
      isLoading={start.isPending}
      aria-disabled={start.isInert || undefined}
      title={start.blocker ?? undefined}
      onClick={() => !start.isInert && start.run()}
    >
      {t('maintenance.start.button')}
    </Button>
  );
}

/** Kills the process after a confirmation. */
function ForceStopButton({ server }: { server: ServerSummaryDto }) {
  const { t } = useTranslation();
  const forceStop = useForceStop(server);
  // Only while a process exists, so a start or stop that hangs has a way out.
  if (forceStop.blocker !== null) {
    return null;
  }

  return (
    <>
      <Button
        variant="secondary"
        destructive
        leftIcon={OctagonX}
        isLoading={forceStop.isPending}
        aria-disabled={forceStop.isInert || undefined}
        title={forceStop.blocker ?? undefined}
        onClick={() => !forceStop.isInert && forceStop.open()}
      >
        {t('maintenance.forceStop.button')}
      </Button>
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

/**
 * Shortcut to the Maintenance controls (DSM-00184, DSM-00187): Start while the server is not
 * running, Restart and Stop while it is, and Force-stop whenever a process exists. Same
 * blockers, dialogs and toasts as the Maintenance page.
 */
export function ServerPowerButtons({ server }: { server: ServerSummaryDto }) {
  return (
    <>
      {server.status === SERVER_STATUS.RUNNING ? (
        <>
          <GracefulButton kind="restart" server={server} />
          <GracefulButton kind="stop" server={server} />
        </>
      ) : (
        <StartButton server={server} />
      )}
      <ForceStopButton server={server} />
    </>
  );
}
