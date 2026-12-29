import { ApiError } from '@aegis/api-client';
import type {
  ApiErrorCode,
  ConfigDiagnosticDto,
  ConfigRevisionSource,
  ServerDzConfigResponseDto,
} from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core/i18n';

import type { ConfigEditorMode, ConfigEditSession } from './server-config.types';

export const CONFIG_LOCK_HEARTBEAT_MS = 30_000;
export const LIVE_DIAGNOSTICS_DEBOUNCE_MS = 250;

export function isApiErrorCode(error: unknown, code: ApiErrorCode): boolean {
  return error instanceof ApiError && error.errorCode === code;
}

export function deriveEditorMode(
  config: ServerDzConfigResponseDto,
  session: ConfigEditSession,
  isServerRunning: boolean,
): ConfigEditorMode {
  if (session.status === 'editing') {
    return { kind: 'editing' };
  }
  if (session.status === 'lost') {
    return { kind: 'lock-lost' };
  }
  // config.serverRunning is a fetch-time snapshot; only the live status follows start and stop.
  if (!config.exists) {
    return { kind: 'missing', serverRunning: isServerRunning };
  }
  if (isServerRunning) {
    return { kind: 'running' };
  }
  if (config.lock && !config.lock.heldByYou) {
    return {
      kind: 'locked-by-other',
      holderName: config.lock.holderName,
      acquiredAt: config.lock.acquiredAt,
    };
  }
  return { kind: 'viewing' };
}

export function isSessionDirty(session: ConfigEditSession): boolean {
  return session.status === 'editing' && session.draft !== session.baseContent;
}

export function countDiagnostics(diagnostics: readonly ConfigDiagnosticDto[]): {
  errors: number;
  warnings: number;
} {
  const errors = diagnostics.filter(diagnostic => diagnostic.severity === 'error').length;
  return { errors, warnings: diagnostics.length - errors };
}

export function formatConfigTimestamp(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(i18n.language);
}

export function revisionSourceLabel(source: ConfigRevisionSource): string {
  return i18n.t(`serverSettings.config.revisions.sources.${source}`);
}
