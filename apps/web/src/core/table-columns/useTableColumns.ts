import { useMemo } from 'react';

import type { TableColumnItem } from '@aegis/ui';

import { localStorageDriver, useStorage } from '../storage';

import { reconcileColumns } from './reconcile-columns';

/**
 * The saved column choice of one table and its handlers. `defaults` and `trailingIds` must be
 * stable (module constants).
 */
export function useTableColumns(
  storageKey: string,
  defaults: TableColumnItem[],
  trailingIds: readonly string[],
) {
  const [stored, setStored] = useStorage<TableColumnItem[]>(
    storageKey,
    defaults,
    localStorageDriver,
  );
  const columns = useMemo(
    () => reconcileColumns(stored, defaults, trailingIds),
    [stored, defaults, trailingIds],
  );
  const visibleColumns = useMemo(() => columns.filter(column => column.isVisible), [columns]);
  const reconcile = (value: unknown) => reconcileColumns(value, defaults, trailingIds);

  return {
    columns,
    visibleColumns,
    setVisibility: (columnId: string, isVisible: boolean) => {
      if (defaults.some(column => column.id === columnId && column.canHide === false)) return;
      setStored(previous =>
        reconcile(previous).map(column =>
          column.id === columnId ? { ...column, isVisible } : column,
        ),
      );
    },
    reorder: (reordered: TableColumnItem[]) => setStored(reconcile(reordered)),
    reset: () => setStored(defaults),
    showAll: () =>
      setStored(previous => reconcile(previous).map(column => ({ ...column, isVisible: true }))),
  };
}
