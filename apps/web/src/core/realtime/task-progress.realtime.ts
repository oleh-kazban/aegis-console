import type { QueryClient } from '@tanstack/react-query';

import { type BackgroundTasksListResponseDto, taskProgressEventSchema } from '@aegis/api-contracts';

export const TASKS_QUERY_KEY = ['tasks'] as const;

export function applyTaskProgress(queryClient: QueryClient, raw: unknown): void {
  const parsed = taskProgressEventSchema.safeParse(raw);
  if (!parsed.success) return;

  const { task } = parsed.data;

  queryClient.setQueryData<BackgroundTasksListResponseDto>(TASKS_QUERY_KEY, current => {
    const existing = current?.tasks ?? [];
    const idx = existing.findIndex(item => item.id === task.id);
    const next =
      idx === -1 ? [task, ...existing] : existing.map(item => (item.id === task.id ? task : item));
    return { tasks: next };
  });

  if (task.state !== 'running' && task.serverId) {
    void queryClient.invalidateQueries({ queryKey: ['server-mods', task.serverId] });
    void queryClient.invalidateQueries({ queryKey: ['server-update-status', task.serverId] });
  }
}
