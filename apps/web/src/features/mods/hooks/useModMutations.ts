import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { ServerModDto, ServerModsListResponseDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { i18n, notifyApiError, notifySuccess } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../../core/realtime/task-progress.realtime';
import { modsQueryKeys, useInvalidateMods } from '../mods.queries';

export function useModMutations(serverId: string, options: { onDeleted?: () => void } = {}) {
  const queryClient = useQueryClient();
  const invalidateMods = useInvalidateMods(serverId);

  const toggleMutation = useMutation({
    mutationFn: ({ modId, enabled }: { modId: string; enabled: boolean }) =>
      apiClient.mods.update(serverId, modId, { enabled }),
    onSuccess: updated => {
      invalidateMods();
      notifySuccess(updated.enabled ? 'MOD_ENABLED' : 'MOD_DISABLED', { name: updated.name });
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.errors.toggleFailed')),
  });

  const markSyncedMutation = useMutation({
    mutationFn: (mod: ServerModDto) =>
      apiClient.mods.update(serverId, mod.id, { markSynced: true }),
    onSuccess: updated => {
      invalidateMods();
      notifySuccess('MOD_MARKED_SYNCED', { name: updated.name });
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.errors.markSyncedFailed')),
  });

  const deleteMutation = useMutation({
    mutationFn: (input: ServerModDto | { mod: ServerModDto; deleteCache?: boolean }) => {
      const mod = 'mod' in input ? input.mod : input;
      const deleteCache = 'mod' in input ? input.deleteCache : undefined;
      return deleteCache
        ? apiClient.mods.delete(serverId, mod.id, { deleteCache: true })
        : apiClient.mods.delete(serverId, mod.id);
    },
    onSuccess: (_res, input) => {
      const mod = 'mod' in input ? input.mod : input;
      options.onDeleted?.();
      invalidateMods();
      notifySuccess('MOD_DELETED', { name: mod.name });
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.errors.removeFailed')),
  });

  const reorderMutation = useMutation({
    mutationFn: (modIds: string[]) => apiClient.mods.reorder(serverId, { modIds }),
    onMutate: async modIds => {
      await queryClient.cancelQueries({ queryKey: modsQueryKeys.list(serverId) });
      const previous = queryClient.getQueryData<ServerModsListResponseDto>(
        modsQueryKeys.list(serverId),
      );
      if (previous) {
        const byId = new Map(previous.mods.map(m => [m.id, m]));
        const reordered = modIds
          .map((id, idx) => {
            const found = byId.get(id);
            return found ? { ...found, loadOrder: idx } : null;
          })
          .filter((item): item is ServerModDto => item !== null);
        queryClient.setQueryData<ServerModsListResponseDto>(modsQueryKeys.list(serverId), {
          ...previous,
          mods: reordered,
        });
      }
      return { previous };
    },
    onSuccess: updated => {
      queryClient.setQueryData(modsQueryKeys.list(serverId), updated);
      notifySuccess('MODS_REORDERED');
    },
    onError: (err: Error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(modsQueryKeys.list(serverId), context.previous);
      }
      notifyApiError(err, i18n.t('mods.errors.reorderFailed'));
    },
  });

  const checkUpdatesMutation = useMutation({
    mutationFn: () => apiClient.mods.checkUpdates(serverId),
    onSuccess: result => {
      queryClient.setQueryData(modsQueryKeys.list(serverId), result);
      notifySuccess('MOD_UPDATES_CHECKED', { count: result.updateAvailableCount });
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.errors.updateCheckFailed')),
  });

  const downloadMutation = useMutation({
    mutationFn: (mod: ServerModDto) => apiClient.mods.download(serverId, mod.id),
    onSuccess: (_res, mod) => {
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      showToast.success(
        i18n.t('mods.sync.downloadStartedTitle'),
        i18n.t('mods.sync.downloadStartedDescription', { name: mod.name }),
      );
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.sync.downloadFailed')),
  });

  const downloadBatchMutation = useMutation({
    mutationFn: () => apiClient.mods.downloadBatch(serverId, { scope: 'missing_and_outdated' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      showToast.success(
        i18n.t('mods.sync.batchStartedTitle'),
        i18n.t('mods.sync.batchStartedDescription'),
      );
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.sync.downloadFailed')),
  });

  const verifyMutation = useMutation({
    mutationFn: (mod?: ServerModDto) =>
      apiClient.mods.verify(serverId, mod ? { modId: mod.id } : {}),
    onSuccess: (_res, mod) => {
      void queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      showToast.success(
        i18n.t('mods.sync.verifyStartedTitle'),
        mod
          ? i18n.t('mods.sync.verifySingleDescription', { name: mod.name })
          : i18n.t('mods.sync.verifyAllDescription'),
      );
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.sync.verifyFailed')),
  });

  return {
    toggleMutation,
    markSyncedMutation,
    deleteMutation,
    reorderMutation,
    checkUpdatesMutation,
    downloadMutation,
    downloadBatchMutation,
    verifyMutation,
  };
}
