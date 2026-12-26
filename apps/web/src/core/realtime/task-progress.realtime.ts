import type { QueryClient } from '@tanstack/react-query';

import { type BackgroundTasksListResponseDto, taskProgressEventSchema } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { backupsQueryKeys } from '../../features/backups/backups.queries';
import { modsQueryKeys } from '../../features/mods/mods.queries';
import { invalidateModuleState } from '../../features/modules/module-cache';
import { i18n } from '../i18n';

export const TASKS_QUERY_KEY = ['tasks'] as const;

const toastedTaskIds = new Set<string>();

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

  if ((task.state === 'succeeded' || task.state === 'failed') && !toastedTaskIds.has(task.id)) {
    toastedTaskIds.add(task.id);
    const description = task.message ?? task.label;
    if (task.state === 'failed') showToast.error(i18n.t('shell.tasks.failedTitle'), description);
    else if (task.partial) showToast.warning(i18n.t('shell.tasks.partialTitle'), description);
    else showToast.success(i18n.t('shell.tasks.succeededTitle'), description);
  }

  if (task.state !== 'running' && task.serverId) {
    if (task.kind === 'server_backup') {
      void queryClient.invalidateQueries({ queryKey: backupsQueryKeys.list(task.serverId) });
    }
    void queryClient.invalidateQueries({ queryKey: modsQueryKeys.list(task.serverId) });
    void invalidateModuleState(queryClient, task.serverId);
    void queryClient.invalidateQueries({ queryKey: ['server-update-status', task.serverId] });
  }
}
