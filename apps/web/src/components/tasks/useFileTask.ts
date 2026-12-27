import { useQuery } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { BackgroundTaskDto } from '@aegis/api-contracts';

import { TASKS_QUERY_KEY } from '../../core/realtime/task-progress.realtime';

export const CANCELLED = {
  server_backup: 'BACKUP_CANCELLED',
  server_restore: 'RESTORE_CANCELLED',
  server_wipe: 'WIPE_CANCELLED',
} as const;
export type FileTaskKind = keyof typeof CANCELLED;

/** The backup, restore or wipe running for a server. */
export function useFileTask(serverId: string): BackgroundTaskDto | undefined {
  const { data } = useQuery({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => apiClient.tasks.list(),
    staleTime: 30_000,
  });
  return data?.tasks.find(
    task => task.state === 'running' && task.kind in CANCELLED && task.serverId === serverId,
  );
}
