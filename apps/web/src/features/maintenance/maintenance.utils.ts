import {
  type LaunchCommandPreviewDto,
  SERVER_STATUS,
  type ServerPendingStopDto,
  type ServerStatus,
} from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core/i18n';

import type { GracefulStopKind } from './graceful-stop.copy';

export interface StartReadinessInput {
  status: ServerStatus;
  /** Launch command preview with the edit lock; `undefined` while it loads. */
  preview: LaunchCommandPreviewDto | undefined;
  /** The preview request failed; the server still validates on start. */
  previewFailed: boolean;
}

/**
 * Why the server cannot be started right now (DSM-00169), or `null` when Start is allowed.
 * The server enforces the same rules; this only explains them before the click.
 */
export function getStartBlocker({
  status,
  preview,
  previewFailed,
}: StartReadinessInput): string | null {
  if (status === SERVER_STATUS.RUNNING) {
    return i18n.t('maintenance.blockers.alreadyRunning');
  }
  if (status === SERVER_STATUS.STARTING) {
    return i18n.t('maintenance.blockers.alreadyStarting');
  }
  if (status === SERVER_STATUS.STOPPING) {
    return i18n.t('maintenance.blockers.stopping');
  }
  if (previewFailed) {
    return null;
  }
  if (!preview) {
    return i18n.t('maintenance.blockers.checking');
  }
  if (preview.editLock) {
    return i18n.t('maintenance.blockers.editLocked', {
      holderName: preview.editLock.holderName,
    });
  }
  if (!preview.command.ready) {
    const issue = preview.command.issues.find(item => item.severity === 'error');
    return issue
      ? i18n.t('maintenance.blockers.commandNotReadyWithIssue', { issue: issue.message })
      : i18n.t('maintenance.blockers.commandNotReady');
  }
  return null;
}

/**
 * Why the server cannot be force-stopped (DSM-00170), or `null` when it can. Force-stop also
 * works while `stopping`: it is the way out of a graceful stop that does not finish.
 */
export function getForceStopBlocker(status: ServerStatus): string | null {
  if (status === SERVER_STATUS.STOPPED || status === SERVER_STATUS.FAILED) {
    return i18n.t('maintenance.blockers.notRunning');
  }
  return null;
}

export interface GracefulStopState {
  kind: GracefulStopKind;
  status: ServerStatus;
  pendingStop: ServerPendingStopDto | null | undefined;
  /** The pending stop / current stop is part of a restart (DSM-00168). */
  restartRequested: boolean;
}

/**
 * Why the server cannot be stopped or restarted gracefully (DSM-00171/00172), or `null` when it
 * can. A scheduled stop or restart has to be cancelled before another one is chosen.
 */
export function getGracefulStopBlocker({
  kind,
  status,
  pendingStop,
  restartRequested,
}: GracefulStopState): string | null {
  if (status === SERVER_STATUS.STARTING) {
    return i18n.t('maintenance.blockers.stillStarting');
  }
  if (status === SERVER_STATUS.STOPPING) {
    return restartRequested
      ? i18n.t('maintenance.blockers.restarting')
      : i18n.t('maintenance.blockers.alreadyStopping');
  }
  if (status !== SERVER_STATUS.RUNNING) {
    return kind === 'restart'
      ? i18n.t('maintenance.blockers.notRunningUseStart')
      : i18n.t('maintenance.blockers.notRunning');
  }
  if (pendingStop) {
    return restartRequested
      ? i18n.t('maintenance.blockers.restartScheduled')
      : i18n.t('maintenance.blockers.stopScheduled');
  }
  return null;
}

/** Whether a pending stop belongs to this tile: a scheduled restart to Restart, else to Stop. */
export function ownsPendingStop(kind: GracefulStopKind, restartRequested: boolean): boolean {
  return (kind === 'restart') === restartRequested;
}

/** "4:05" or "1:00:00" until a scheduled stop; never negative. */
export function formatCountdown(remainingMs: number): string {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** Label of a delay preset in the Stop dialog. */
export function formatDelayPreset(delaySec: number): string {
  if (delaySec === 0) {
    return i18n.t('maintenance.dialog.delayNow');
  }
  return i18n.t('maintenance.dialog.delayMinutes', { minutes: delaySec / 60 });
}

/** "PID 4242 · started 17 Nov 2026, 10:00" for the process summary line. */
export function formatRuntime(runtime: { pid: number; startedAt: string }): string {
  return i18n.t('maintenance.lifecycle.runtime', {
    pid: runtime.pid,
    startedAt: new Date(runtime.startedAt).toLocaleString(i18n.language),
  });
}
