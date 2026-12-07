import { useRef } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { apiClient } from '@aegis/api-client';
import {
  isServerActiveStatus,
  type ServerDetailDto,
  type ServerSummaryDto,
  type UpdateServerDto,
} from '@aegis/api-contracts';
import {
  i18n,
  notifyApiError,
  notifySuccess,
  serverQueries,
  serverQueryKeys,
  useActiveServer,
  useInvalidateServerList,
} from '@aegis/web/core';

import { invalidateServerChanged, removeServerQueries } from '../server-cache';

import type { ServerSaveCallbacks } from './useServerSettingsForm';

export function useServerSettingsPage() {
  const queryClient = useQueryClient();
  const invalidateServerList = useInvalidateServerList();
  const navigate = useNavigate();
  const {
    servers,
    activeServer,
    activeServerId,
    setActiveServerId,
    isLoading: isServersLoading,
  } = useActiveServer();

  const updateInFlightRef = useRef(false);
  const reportErrorRef = useRef<ServerSaveCallbacks['onError'] | null>(null);
  const deleteInFlightRef = useRef(false);
  const deleteDoneRef = useRef<(() => void) | undefined>(undefined);

  // Delete Mutation declared ahead of detail query to guard active query state
  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!activeServerId) throw new Error(i18n.t('serverSettings.errors.noActiveServer'));
      return apiClient.servers.delete(activeServerId);
    },
    onSuccess: () => {
      const cachedDetail = activeServerId
        ? queryClient.getQueryData<ServerDetailDto>(serverQueryKeys.detail(activeServerId))
        : undefined;
      const deletedServerName =
        cachedDetail?.name ??
        activeServer?.name ??
        i18n.t('serverSettings.page.deletedServerFallback');
      deleteDoneRef.current?.();
      const deletedId = activeServerId;
      if (deletedId) {
        removeServerQueries(queryClient, deletedId);
      }
      queryClient.setQueryData<ServerSummaryDto[]>(serverQueryKeys.list(), old =>
        old ? old.filter(s => s.id !== deletedId) : [],
      );
      invalidateServerList();
      notifySuccess('SERVER_DELETED', { name: deletedServerName });

      // Edits to a deleted server cannot be saved anymore; leave without the discard prompt.
      const nextServer = servers.find(s => s.id !== deletedId);
      if (nextServer) {
        setActiveServerId(nextServer.id, { ignoreBlocker: true });
      } else {
        void navigate({
          to: '/dashboard',
          ignoreBlocker: true,
          search: ((prev: Record<string, unknown>) => {
            const next = { ...prev };
            delete next.serverId;
            return next;
          }) as never,
        });
      }
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('serverSettings.page.deleteErrorTitle')),
    onSettled: () => {
      deleteInFlightRef.current = false;
    },
  });

  // Detail query for active server - disabled while delete is pending or complete
  const {
    data: detail,
    isLoading: isDetailLoading,
    error: detailError,
  } = useQuery({
    ...serverQueries.detail(activeServerId ?? ''),
    enabled: Boolean(activeServerId) && !deleteMutation.isPending && !deleteMutation.isSuccess,
    // This page shows a missing server in its own words (the maintenance page reads the same query).
    meta: { suppressErrorToast: true },
  });

  const isServerLocked = detail ? isServerActiveStatus(detail.status) : false;
  const isDeleteDisabled = !detail || isServerLocked;
  // Save Mutation
  const updateMutation = useMutation({
    mutationFn: (payload: UpdateServerDto) => {
      if (!activeServerId) throw new Error(i18n.t('serverSettings.errors.noActiveServer'));
      return apiClient.servers.update(activeServerId, payload);
    },
    onSuccess: updatedServer => {
      if (activeServerId) {
        queryClient.setQueryData(serverQueryKeys.detail(activeServerId), updatedServer);
        void invalidateServerChanged(queryClient, activeServerId);
      }
      invalidateServerList();
      notifySuccess('SERVER_UPDATED', { name: updatedServer.name });
    },
    // The single decision point; it runs even after the form unmounted, and then it toasts.
    onError: err => {
      if (!reportErrorRef.current?.(err))
        notifyApiError(err, i18n.t('serverSettings.page.updateErrorTitle'));
    },
    onSettled: () => {
      updateInFlightRef.current = false;
    },
  });

  const handleSave = (payload: UpdateServerDto, callbacks: ServerSaveCallbacks) => {
    if (updateMutation.isPending || updateInFlightRef.current) return;
    updateInFlightRef.current = true;
    reportErrorRef.current = callbacks.onError;
    updateMutation.mutate(payload, { onSuccess: saved => callbacks.onSaved(saved) });
  };
  const handleConfirmDelete = (onDone?: () => void) => {
    if (deleteMutation.isPending || deleteInFlightRef.current) return;
    deleteInFlightRef.current = true;
    deleteDoneRef.current = onDone;
    deleteMutation.mutate();
  };

  return {
    servers,
    activeServer,
    detail,
    detailError,
    isLoading: isServersLoading || isDetailLoading,
    isServerLocked,
    isDeleteDisabled,
    updateMutationPending: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
    handleSave,
    handleConfirmDelete,
  };
}
