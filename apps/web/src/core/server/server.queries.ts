import { useCallback } from 'react';

import { queryOptions, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { ServerRestartFailedEventDto } from '@aegis/api-contracts';

export const serverQueryKeys = {
  all: ['servers'] as const,
  list: () => [...serverQueryKeys.all, 'list'] as const,
  detail: (id: string) => [...serverQueryKeys.all, 'detail', id] as const,
  launchCommand: (id: string) => [...serverQueryKeys.all, 'launch-command', id] as const,
  /** Live A2S info of a running server (DSM-00190). */
  query: (id: string) => [...serverQueryKeys.all, 'query', id] as const,
  /** CPU and memory samples of a running server (DSM-00177); SSE appends to it. */
  telemetry: (id: string) => [...serverQueryKeys.all, 'telemetry', id] as const,
  /** Client-only: the last scheduled stop that failed when due (SSE, DSM-00171). */
  stopFailure: (id: string) => [...serverQueryKeys.all, 'stop-failure', id] as const,
  /** Client-only: the last restart that failed in its stop or start phase (SSE, DSM-00172). */
  restartFailure: (id: string) => [...serverQueryKeys.all, 'restart-failure', id] as const,
};

export function useInvalidateServerList() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: serverQueryKeys.list() });
  }, [queryClient]);
}

/** A scheduled stop that came due but could not run (`server.stop.failed`). */
export interface ServerStopFailure {
  errorCode: string;
  message: string;
  at: string;
}

/** A restart that failed in its stop or start phase (`server.restart.failed`). */
export interface ServerRestartFailure extends ServerStopFailure {
  phase: ServerRestartFailedEventDto['phase'];
}

export const serverQueries = {
  list: () =>
    queryOptions({
      queryKey: serverQueryKeys.list(),
      queryFn: () => apiClient.servers.list(),
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: serverQueryKeys.detail(id),
      queryFn: () => apiClient.servers.get(id),
      enabled: Boolean(id),
    }),
  /** Launch context (platform, mod folders) and the saved compiled command (DSM-00125). */
  launchCommand: (id: string) =>
    queryOptions({
      queryKey: serverQueryKeys.launchCommand(id),
      queryFn: () => apiClient.servers.getLaunchCommand(id),
      enabled: Boolean(id),
      // Mod changes on /mods alter the command; always refetch when the settings page mounts.
      staleTime: 0,
      meta: { suppressErrorToast: true },
    }),
  /**
   * Live A2S info (DSM-00190). An unreachable server is a normal answer, so this never toasts.
   * Polled while the page is visible; the server caches the answer for 5 s.
   */
  query: (id: string, { enabled }: { enabled: boolean }) =>
    queryOptions({
      queryKey: serverQueryKeys.query(id),
      queryFn: () => apiClient.servers.getQuery(id),
      enabled: Boolean(id) && enabled,
      refetchInterval: 5_000,
      // After a restart the old answer must not linger: refetch as soon as the server runs again.
      staleTime: 0,
      meta: { suppressErrorToast: true },
    }),
  /**
   * The latest samples (DSM-00177). Loaded once, then kept current by `server.telemetry` events
   * (DSM-00179), so there is no polling; the 30 s stale time refetches after a broken stream.
   * A failure shows inline on the cards, so it never toasts.
   */
  telemetry: (id: string, { enabled }: { enabled: boolean }) =>
    queryOptions({
      queryKey: serverQueryKeys.telemetry(id),
      queryFn: () => apiClient.servers.getTelemetry(id),
      enabled: Boolean(id) && enabled,
      staleTime: 30_000,
      meta: { suppressErrorToast: true },
    }),
  /** Filled only by the SSE handler; never fetched from the API. */
  stopFailure: (id: string) =>
    queryOptions<ServerStopFailure | null>({
      queryKey: serverQueryKeys.stopFailure(id),
      queryFn: () => null,
      initialData: null,
      staleTime: Infinity,
      gcTime: Infinity,
    }),
  /** Filled only by the SSE handler; never fetched from the API. */
  restartFailure: (id: string) =>
    queryOptions<ServerRestartFailure | null>({
      queryKey: serverQueryKeys.restartFailure(id),
      queryFn: () => null,
      initialData: null,
      staleTime: Infinity,
      gcTime: Infinity,
    }),
};
