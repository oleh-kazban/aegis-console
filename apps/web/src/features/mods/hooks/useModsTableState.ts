import { useMemo, useState } from 'react';

import type { ModSyncStatus, ServerModDto } from '@aegis/api-contracts';
import { useTableColumns } from '@aegis/web/core';

import {
  compareModsByKey,
  DEFAULT_MOD_COLUMNS,
  DEFAULT_SORT_STATE,
  getNextSortState,
  MOD_COLUMNS_STORAGE_KEY,
  type ModSortKey,
  type ModSortState,
  TRAILING_MOD_COLUMN_IDS,
} from '../mods.columns';

export type StatusFilter = 'all' | ModSyncStatus;
export type TargetFilter = 'all' | 'client_server' | 'server_only';

export function useModsTableState(mods: ServerModDto[]) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('all');
  const [sortState, setSortState] = useState<ModSortState>(DEFAULT_SORT_STATE);

  const {
    columns,
    visibleColumns,
    setVisibility: handleColumnVisibilityChange,
    reorder: handleColumnsReorder,
    reset: handleResetColumns,
    showAll: handleShowAllColumns,
  } = useTableColumns(MOD_COLUMNS_STORAGE_KEY, DEFAULT_MOD_COLUMNS, TRAILING_MOD_COLUMN_IDS);

  const handleSort = (clickedKey: ModSortKey) => {
    setSortState(prev => getNextSortState(prev, clickedKey));
  };

  const resetSort = () => setSortState(DEFAULT_SORT_STATE);

  const filteredMods = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mods.filter(mod => {
      if (statusFilter !== 'all' && mod.syncStatus !== statusFilter) return false;
      if (targetFilter !== 'all' && mod.loadTarget !== targetFilter) return false;
      if (!q) return true;
      return (
        mod.name.toLowerCase().includes(q) ||
        mod.folderName.toLowerCase().includes(q) ||
        (mod.workshopId?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [mods, searchQuery, statusFilter, targetFilter]);

  const sortedMods = useMemo(() => {
    const dir = sortState.direction === 'asc' ? 1 : -1;
    return [...filteredMods].sort((a, b) => {
      const cmp = compareModsByKey(a, b, sortState.key, dir);
      return cmp !== 0 ? cmp : a.loadOrder - b.loadOrder;
    });
  }, [filteredMods, sortState]);

  const isFiltered = searchQuery.trim() !== '' || statusFilter !== 'all' || targetFilter !== 'all';
  const isCustomSorted = sortState.key !== 'order' || sortState.direction !== 'asc';

  return {
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    targetFilter,
    setTargetFilter,
    sortState,
    columns,
    visibleColumns,
    sortedMods,
    isFiltered,
    isCustomSorted,
    handleSort,
    resetSort,
    handleColumnVisibilityChange,
    handleColumnsReorder,
    handleResetColumns,
    handleShowAllColumns,
  };
}
