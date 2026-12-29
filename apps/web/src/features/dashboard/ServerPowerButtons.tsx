import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { OctagonX, Play, Undo2 } from 'lucide-react';

import { SERVER_STATUS, type ServerSummaryDto } from '@aegis/api-contracts';
import { Button, Confirmation } from '@aegis/ui';
import { i18n } from '@aegis/web/core';

import {
  formatCountdown,
  StopServerDialog,
  useForceStop,
  useGracefulStop,
  useStartServer,
} from '../maintenance';

type GracefulButtonProps = { kind: 'stop' | 'restart'; server: ServerSummaryDto };

/** The scheduled stop or restart of this kind, with its countdown and Cancel. */
function PendingNotice({ kind, server }: GracefulButtonProps) {
  const { t } = useTranslation();
  const stop = useGracefulStop(kind, server);
  const { ownPending, remainingMs } = stop;

  return (
    <>
      {ownPending && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-1 text-xs">
          <div>
            <p className="font-semibold text-[var(--color-text-main)]">
              {t(`maintenance.${kind}.scheduledFor`, {
                time: new Date(ownPending.executeAt).toLocaleTimeString(i18n.language),
              })}
            </p>
            <p className="text-[var(--color-text-secondary)]">
              {remainingMs > 0
                ? t(`maintenance.${kind}.countdown`, { countdown: formatCountdown(remainingMs) })
                : t(`maintenance.${kind}.due`)}
            </p>
          </div>
          <Button
            variant="secondary"
            leftIcon={Undo2}
            isLoading={stop.cancel.isPending}
            onClick={() => stop.cancel.run()}
          >
            {t(`maintenance.${kind}.cancel`)}
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * Opens the same dialog as the Maintenance page, so players always get the warning choice. Stop
 * also overrides a pending restart, after a confirmation.
 */
function GracefulButton({ kind, server }: GracefulButtonProps) {
  const { t } = useTranslation();
  const stop = useGracefulStop(kind, server);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const cancelsRestart = kind === 'stop' && stop.restartPending;
  const blocker = cancelsRestart ? null : stop.blocker;
  const isInert = blocker !== null || stop.isPending;
  // The restart can be cancelled elsewhere; a later one must not reopen the confirmation.
  if (confirmOpen && !cancelsRestart) setConfirmOpen(false);

  return (
    <>
      <Button
        variant="secondary"
        leftIcon={stop.copy.icon}
        isLoading={stop.isPending}
        aria-disabled={isInert || undefined}
        title={blocker ?? undefined}
        onClick={() => {
          if (isInert) return;
          if (cancelsRestart) setConfirmOpen(true);
          else stop.openDialog();
        }}
      >
        {t(`maintenance.${kind}.button`)}
      </Button>
      {stop.dialogProps && <StopServerDialog {...stop.dialogProps} />}
      {confirmOpen && cancelsRestart && (
        <Confirmation
          title={t('maintenance.stop.cancelRestartTitle', { name: server.name })}
          description={t('maintenance.stop.cancelRestartDescription')}
          variant="danger"
          confirmLabel={t('maintenance.stop.submitNow')}
          cancelLabel={t('maintenance.forceStop.keepRunning')}
          onConfirm={() => {
            setConfirmOpen(false);
            stop.submit({ delaySec: 0 });
          }}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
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
          <PendingNotice kind="restart" server={server} />
          <PendingNotice kind="stop" server={server} />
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
