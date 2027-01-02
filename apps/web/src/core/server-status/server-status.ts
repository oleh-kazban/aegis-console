import {
  isServerActiveStatus,
  SERVER_STATUS,
  type ServerAutoStartProblemDto,
  type ServerLastExitDto,
  type ServerStatus,
} from '@aegis/api-contracts';
import type { StatusTagStatus } from '@aegis/ui';

import { i18n } from '../i18n';

interface ServerStatusVisualMeta {
  tagStatus: StatusTagStatus;
  dotClass: string;
  textClass: string;
}

export interface ServerStatusPresentation extends ServerStatusVisualMeta {
  label: string;
  isActive: boolean;
}

export const SERVER_STATUS_VISUAL_META: Record<ServerStatus, ServerStatusVisualMeta> = {
  running: {
    tagStatus: 'online',
    dotClass: 'bg-[var(--color-success)]',
    textClass: 'text-[var(--color-success)]',
  },
  starting: {
    tagStatus: 'restarting',
    dotClass: 'bg-[var(--color-warning)] animate-pulse',
    textClass: 'text-[var(--color-warning)]',
  },
  stopping: {
    tagStatus: 'restarting',
    dotClass: 'bg-[var(--color-warning)]',
    textClass: 'text-[var(--color-warning)]',
  },
  failed: {
    tagStatus: 'danger',
    dotClass: 'bg-[var(--color-danger)]',
    textClass: 'text-[var(--color-danger)]',
  },
  stopped: {
    tagStatus: 'stopped',
    dotClass: 'bg-[var(--color-text-muted)]',
    textClass: 'text-[var(--color-text-muted)]',
  },
};

export function getServerStatusPresentation(status: ServerStatus): ServerStatusPresentation {
  return {
    ...SERVER_STATUS_VISUAL_META[status],
    label: i18n.t(`serverStatus.${status}`),
    isActive: isServerActiveStatus(status),
  };
}

export interface ServerExitPresentation {
  /** Short label, e.g. "Crashed (exit 1)". */
  label: string;
  /** Full sentence for tooltips and screen readers, including the time. */
  description: string;
  /** What to do about an automatic start that did not happen (DSM-00418). */
  body?: string;
}

function exitDetail(lastExit: ServerLastExitDto): string | null {
  if (lastExit.signal) {
    return lastExit.signal;
  }
  return lastExit.exitCode === null
    ? null
    : i18n.t('shell.serverExit.exitCode', { code: lastExit.exitCode });
}

function describeAutoStartProblem(problem: ServerAutoStartProblemDto): ServerExitPresentation {
  const label =
    problem.reason === 'gave_up'
      ? i18n.t('serverAutoStart.gaveUp')
      : i18n.t('serverAutoStart.notStarted', {
          reason: i18n.t(`serverAutoStart.reason.${problem.reason}`),
        });
  const body = i18n.t(`serverAutoStart.body.${problem.reason}`);
  const at = new Date(problem.at).toLocaleString(i18n.language);
  return { label, body, description: i18n.t('serverAutoStart.description', { label, body, at }) };
}

/**
 * Why the server is `failed` (DSM-00164): only unexpected exits are explained in the shell, so
 * this returns `null` for any other status or when no exit was recorded. An automatic start
 * problem of a `failed` or `stopped` server wins over the exit.
 */
export function getServerExitPresentation(
  status: ServerStatus,
  lastExit: ServerLastExitDto | null,
  problem?: ServerAutoStartProblemDto | null,
): ServerExitPresentation | null {
  if (problem && (status === SERVER_STATUS.FAILED || status === SERVER_STATUS.STOPPED)) {
    return describeAutoStartProblem(problem);
  }
  if (status !== SERVER_STATUS.FAILED || !lastExit) {
    return null;
  }
  return describeServerExit(lastExit);
}

/** How and when the last run ended, whatever the current status (DSM-00350). */
export function describeServerExit(lastExit: ServerLastExitDto): ServerExitPresentation {
  const reason = i18n.t(`serverExitReason.${lastExit.reason}`);
  const detail = exitDetail(lastExit);
  const label = detail ? i18n.t('shell.serverExit.label', { reason, detail }) : reason;
  const at = new Date(lastExit.at).toLocaleString(i18n.language);
  return { label, description: i18n.t('shell.serverExit.description', { label, at }) };
}
