import { useRef, useState } from 'react';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  type BatchAddServerModsDto,
  type ModLoadTarget,
  WORKSHOP_SEARCH_MAX_PAGE,
  type WorkshopSearchResponseDto,
} from '@aegis/api-contracts';
import { i18n, notifyApiError, notifySuccess } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../../../core/realtime/task-progress.realtime';
import { useSteamCmdHealth } from '../../../steam';
import { useInvalidateMods } from '../../mods.queries';

import { toBatchAddMods, toggleIdInSet } from './add-mod.utils';

const pageSize = 10;

export function useWorkshopSearch({
  serverId,
  installedWorkshopIds,
  loadTarget,
  onClose,
}: {
  serverId: string;
  installedWorkshopIds: Set<string>;
  loadTarget: ModLoadTarget;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const invalidateMods = useInvalidateMods(serverId);
  const { isWorkshopReady } = useSteamCmdHealth();
  const searchInFlightRef = useRef(false);
  const batchAddInFlightRef = useRef(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [searchResult, setSearchResult] = useState<WorkshopSearchResponseDto | null>(null);
  const [missingApiKey, setMissingApiKey] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [markAsInstalled, setMarkAsInstalled] = useState(false);
  const [installOverride, setInstallOverride] = useState<boolean | null>(null);
  const installAfterAdd = isWorkshopReady && (installOverride ?? true);

  const searchMutation = useMutation({
    mutationFn: (params: { q: string; page: number }) =>
      apiClient.mods.searchWorkshop({ q: params.q, page: params.page, pageSize }),
    onSuccess: data => {
      setMissingApiKey(false);
      setSearchResult(data);
      setPage(data.page);
      setSelectedIds(new Set());
    },
    onError: (err: Error) => {
      if (err instanceof ApiError && err.errorCode === 'STEAM_WEB_API_KEY_REQUIRED') {
        setMissingApiKey(true);
        setSearchResult(null);
        return;
      }
      notifyApiError(err, i18n.t('mods.addMod.search.searchFailed'));
    },
    onSettled: () => {
      searchInFlightRef.current = false;
    },
  });

  const batchAddMutation = useMutation({
    mutationFn: (dto: BatchAddServerModsDto) => apiClient.mods.batchAdd(serverId, dto),
    onSuccess: result => {
      invalidateMods();
      notifySuccess('MODS_BATCH_ADDED', {
        addedCount: result.added.length,
        skippedCount: result.skippedCount,
      });
      if (installAfterAdd && isWorkshopReady && result.added.length > 0) {
        void apiClient.mods
          .downloadBatch(serverId, {
            scope: 'selected',
            modIds: result.added.map(m => m.id),
          })
          .then(() => queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY }))
          .catch((err: unknown) => notifyApiError(err, i18n.t('mods.sync.downloadFailed')));
      }
      onClose();
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.addMod.search.addFailed')),
    onSettled: () => {
      batchAddInFlightRef.current = false;
    },
  });

  const handleSearch = (targetPage: number) => {
    if (searchMutation.isPending || searchInFlightRef.current) return;
    searchInFlightRef.current = true;
    searchMutation.mutate({ q: query.trim(), page: targetPage });
  };

  const toggleItem = (workshopId: string) => {
    setSelectedIds(prev => toggleIdInSet(prev, workshopId));
  };

  const selectedItems =
    searchResult?.items.filter(
      item => selectedIds.has(item.workshopId) && !installedWorkshopIds.has(item.workshopId),
    ) ?? [];

  const handleBatchAdd = () => {
    if (selectedItems.length === 0 || batchAddMutation.isPending || batchAddInFlightRef.current) {
      return;
    }
    batchAddInFlightRef.current = true;
    batchAddMutation.mutate({ mods: toBatchAddMods(selectedItems, loadTarget, markAsInstalled) });
  };

  const totalPages = searchResult
    ? Math.min(WORKSHOP_SEARCH_MAX_PAGE, Math.max(1, Math.ceil(searchResult.total / pageSize)))
    : 1;

  return {
    query,
    setQuery,
    page,
    pageSize,
    totalPages,
    searchResult,
    missingApiKey,
    selectedIds,
    selectedItems,
    markAsInstalled,
    setMarkAsInstalled,
    installAfterAdd,
    setInstallAfterAdd: setInstallOverride,
    isWorkshopReady,
    isSearching: searchMutation.isPending,
    isAdding: batchAddMutation.isPending,
    handleSearch,
    toggleItem,
    handleBatchAdd,
  };
}
