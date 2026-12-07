import { queryOptions } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import { i18n, notifyApiError } from '@aegis/web/core';

export const serverConfigQueryKeys = {
  all: ['server-config'] as const,
  server: (serverId: string) => [...serverConfigQueryKeys.all, serverId] as const,
  serverDz: (serverId: string) => [...serverConfigQueryKeys.server(serverId), 'server-dz'] as const,
  revisions: (serverId: string) =>
    [...serverConfigQueryKeys.server(serverId), 'revisions'] as const,
  revision: (serverId: string, revisionId: string) =>
    [...serverConfigQueryKeys.server(serverId), 'revision', revisionId] as const,
};

export const serverConfigQueries = {
  serverDz: (serverId: string, getSessionToken: () => string) =>
    queryOptions({
      queryKey: serverConfigQueryKeys.serverDz(serverId),
      // The sync brings the database in step with the file and answers like the read-only GET.
      queryFn: async () => {
        try {
          return await apiClient.serverConfig.syncServerDzConfig(serverId, getSessionToken());
        } catch (syncError) {
          notifyApiError(syncError, i18n.t('serverSettings.config.errors.syncFailed'));
          return await apiClient.serverConfig.getServerDzConfig(serverId, getSessionToken());
        }
      },
      // A retry would run the sync again and show a second sync toast.
      retry: false,
      refetchOnWindowFocus: false,
      // The config card shows its own error text.
      meta: { suppressErrorToast: true },
    }),
  revisions: (serverId: string) =>
    queryOptions({
      queryKey: serverConfigQueryKeys.revisions(serverId),
      queryFn: () => apiClient.serverConfig.listConfigRevisions(serverId),
      meta: { suppressErrorToast: true },
    }),
  revision: (serverId: string, revisionId: string) =>
    queryOptions({
      queryKey: serverConfigQueryKeys.revision(serverId, revisionId),
      queryFn: () => apiClient.serverConfig.getConfigRevision(serverId, revisionId),
      staleTime: Infinity,
      meta: { suppressErrorToast: true },
    }),
};
