import { type MouseEvent, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { Undo2 } from 'lucide-react';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import { Button, Notice } from '@aegis/ui';
import { i18n, type ServerRestartFailure, type ServerStopFailure } from '@aegis/web/core';

import type { GracefulStopKind } from '../graceful-stop.copy';
import { formatCountdown } from '../maintenance.utils';
import { useGracefulStop } from '../useGracefulStop';

import { LifecycleActionTile } from './LifecycleActionTile';
import { StopServerDialog } from './StopServerDialog';

export interface GracefulStopTileProps {
  kind: GracefulStopKind;
  server: ServerSummaryDto;
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(i18n.language);

/** Title and text of the inline notice for a stop or restart that failed in the background. */
function describeFailure(
  failure: ServerStopFailure | ServerRestartFailure,
  kind: GracefulStopKind,
) {
  const { message } = failure;
  if (kind === 'restart' && 'phase' in failure && failure.phase === 'start') {
    return {
      title: i18n.t('maintenance.restart.startFailedTitle'),
      body: i18n.t('maintenance.failure.startPhase', { message }),
    };
  }
  return {
    title: i18n.t(`maintenance.${kind}.failedTitle`),
    body: i18n.t('maintenance.failure.stillRunning', { message }),
  };
}

/**
 * Graceful stop or restart control (DSM-00171/00172): opens the dialog (now or after a delay),
 * shows its own scheduled stop/restart with a live countdown and Cancel, and a stop/restart that
 * failed in the background (SSE) as an inline notice.
 */
export function GracefulStopTile({ kind, server }: GracefulStopTileProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const stop = useGracefulStop(kind, server);
  const { ownPending, remainingMs, blocker } = stop;
  const notice = stop.failure ? describeFailure(stop.failure, kind) : null;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (stop.isInert) {
      event.preventDefault();
      return;
    }
    stop.openDialog();
  };

  return (
    <>
      <LifecycleActionTile
        title={t(`maintenance.${kind}.title`)}
        description={t(`maintenance.${kind}.description`)}
        hint={ownPending ? null : blocker}
        hintId={hintId}
        action={
          <div className="space-y-3">
            {notice && (
              <Notice variant="danger" title={notice.title} onClose={stop.clearFailure}>
                {notice.body}
              </Notice>
            )}
            {ownPending ? (
              <>
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs">
                  <p className="font-semibold text-[var(--color-text-main)]">
                    {t(`maintenance.${kind}.scheduledFor`, { time: timeOf(ownPending.executeAt) })}
                  </p>
                  <p className="text-[var(--color-text-secondary)]">
                    {remainingMs > 0
                      ? t(`maintenance.${kind}.countdown`, {
                          countdown: formatCountdown(remainingMs),
                        })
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
              </>
            ) : (
              <Button
                variant="secondary"
                leftIcon={stop.copy.icon}
                isLoading={stop.isPending}
                aria-disabled={stop.isInert || undefined}
                aria-describedby={blocker ? hintId : undefined}
                onClick={handleClick}
              >
                {t(`maintenance.${kind}.button`)}
              </Button>
            )}
          </div>
        }
      />

      {stop.dialogProps && <StopServerDialog {...stop.dialogProps} />}
    </>
  );
}
