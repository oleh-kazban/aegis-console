import { CancelledError, type Query } from '@tanstack/react-query';

import { ApiError, isConnectionProblem } from '@aegis/api-client';

import { i18n, resolveApiErrorMessage } from '../i18n';
import { isConnectionToastShown, notifyApiError, resetConnectionOutage } from '../notifications';

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: { suppressErrorToast?: boolean };
  }
}

export interface QueryErrorHandlerDeps {
  notify?: (error: unknown, fallbackTitle?: string) => unknown;
  now?: () => number;
  windowMs?: number;
  outage?: { isShown(): boolean; reset(): void };
}

export interface QueryErrorHandler {
  onQueryError(error: unknown, query: Pick<Query, 'meta'>): void;
  onRequestSucceeded(): void;
}

function isCancelled(error: unknown): boolean {
  return (
    error instanceof CancelledError ||
    (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')
  );
}

/**
 * Global toast for failed queries: one toast per outage for connection problems, and one per
 * distinct message per window for everything else.
 */
export function createQueryErrorHandler({
  notify = notifyApiError,
  now = Date.now,
  windowMs = 60_000,
  outage = { isShown: isConnectionToastShown, reset: resetConnectionOutage },
}: QueryErrorHandlerDeps = {}): QueryErrorHandler {
  const lastShown = new Map<string, number>();
  let lastConnectionToast = Number.NEGATIVE_INFINITY;

  return {
    onQueryError(error, query) {
      if (isCancelled(error)) return;
      const fallbackTitle = i18n.t('shell.errors.couldNotLoadData');
      if (error instanceof ApiError && error.status === 401) return;

      if (isConnectionProblem(error)) {
        // One toast per outage. The window also covers a single failing endpoint (for example a
        // polled one) while other requests keep resetting the gate.
        if (outage.isShown() || now() - lastConnectionToast < windowMs) return;
        lastConnectionToast = now();
        notify(error, fallbackTitle);
        return;
      }

      if (query.meta?.suppressErrorToast === true) return;

      const { title, description } = resolveApiErrorMessage(error, fallbackTitle);
      const key = `${title}\n${description}`;
      const current = now();
      for (const [entry, shownAt] of lastShown) {
        if (current - shownAt > windowMs) lastShown.delete(entry);
      }
      if (lastShown.has(key)) return;
      lastShown.set(key, current);
      notify(error, fallbackTitle);
    },
    onRequestSucceeded() {
      outage.reset();
    },
  };
}
