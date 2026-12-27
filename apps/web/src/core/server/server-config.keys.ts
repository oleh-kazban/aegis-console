/** Here, not in the feature, so that realtime events can invalidate them without importing it. */
export const serverConfigQueryKeys = {
  all: ['server-config'] as const,
  server: (serverId: string) => [...serverConfigQueryKeys.all, serverId] as const,
  serverDz: (serverId: string) => [...serverConfigQueryKeys.server(serverId), 'server-dz'] as const,
  revisions: (serverId: string) =>
    [...serverConfigQueryKeys.server(serverId), 'revisions'] as const,
  revision: (serverId: string, revisionId: string) =>
    [...serverConfigQueryKeys.server(serverId), 'revision', revisionId] as const,
};
