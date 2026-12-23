export const backupsQueryKeys = {
  list: (serverId: string) => ['server-backups', serverId] as const,
};
