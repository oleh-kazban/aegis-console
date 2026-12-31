import type { QueryClient } from '@tanstack/react-query';

import {
  type BackgroundTaskDto,
  type BackgroundTasksListResponseDto,
  taskProgressEventSchema,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { backupsQueryKeys } from '../../features/backups/backups.queries';
import { modsQueryKeys } from '../../features/mods/mods.queries';
import { invalidateModuleState } from '../../features/modules/module-cache';
import { i18n, resolveApiErrorMessage } from '../i18n';
import { serverQueryKeys } from '../server/server.queries';
import { serverConfigQueryKeys } from '../server/server-config.keys';

export const TASKS_QUERY_KEY = ['tasks'] as const;

const toastedTaskIds = new Set<string>();

function toastOutcome(task: BackgroundTaskDto): void {
  const description = task.message ?? task.label;
  if (task.state === 'failed') {
    // Backup, restore, wipe and a SteamCMD that did not start are translated by code; an unknown code
    // keeps the server's message.
    const byCode =
      ['server_backup', 'server_restore', 'server_wipe'].includes(task.kind) ||
      task.errorCode === 'STEAMCMD_START_FAILED';
    const title = i18n.t('shell.tasks.failedTitle');
    const text = byCode
      ? resolveApiErrorMessage(
          { errorCode: task.errorCode, params: task.errorParams },
          title,
          description,
        )
      : { title, description };
    showToast.error(text.title, text.description);
  } else if (task.kind === 'server_restore') {
    showToast.success(i18n.t('backups.restore.doneTitle'), i18n.t('backups.restore.done'));
  } else if (task.kind === 'server_wipe') {
    showToast.success(i18n.t('maintenance.wipe.doneTitle'), i18n.t('maintenance.wipe.done'));
  } else if (task.partial) {
    showToast.warning(i18n.t('shell.tasks.partialTitle'), description);
  } else {
    showToast.success(i18n.t('shell.tasks.succeededTitle'), description);
  }
}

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
    toastOutcome(task);
  }

  if (task.state !== 'running' && task.serverId) {
    if (['server_backup', 'server_restore', 'server_wipe'].includes(task.kind)) {
      void queryClient.invalidateQueries({ queryKey: backupsQueryKeys.list(task.serverId) });
    }
    if (task.kind === 'server_restore') {
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.all });
      void queryClient.invalidateQueries({
        queryKey: serverConfigQueryKeys.server(task.serverId),
      });
    }
    void queryClient.invalidateQueries({ queryKey: modsQueryKeys.list(task.serverId) });
    void invalidateModuleState(queryClient, task.serverId);
    void queryClient.invalidateQueries({ queryKey: ['server-update-status', task.serverId] });
  }
}
