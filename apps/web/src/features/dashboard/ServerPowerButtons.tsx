import { useTranslation } from 'react-i18next';

import { Play } from 'lucide-react';

import { SERVER_STATUS, type ServerSummaryDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';

import { StopServerDialog, useGracefulStop, useStartServer } from '../maintenance';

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

/**
 * Shortcut to the Maintenance controls (DSM-00184): Start while the server is not running,
 * Restart and Stop while it is. Same blockers, dialogs and toasts as the Maintenance page.
 */
export function ServerPowerButtons({ server }: { server: ServerSummaryDto }) {
  if (server.status !== SERVER_STATUS.RUNNING) {
    return <StartButton server={server} />;
  }
  return (
    <>
      <GracefulButton kind="restart" server={server} />
      <GracefulButton kind="stop" server={server} />
    </>
  );
}
