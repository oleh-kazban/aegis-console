import { useTranslation } from 'react-i18next';

import { Search } from 'lucide-react';

import {
  Input,
  Select,
  type SelectOption,
  type TableColumnItem,
  TableColumnVisibility,
} from '@aegis/ui';

import type { StatusFilter, TargetFilter } from '../hooks/useModsTableState';

export function ModsToolbar({
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  targetFilter,
  onTargetFilterChange,
  columns,
  onColumnVisibilityChange,
  onColumnsReorder,
  onResetColumns,
  onShowAllColumns,
}: {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (value: StatusFilter) => void;
  targetFilter: TargetFilter;
  onTargetFilterChange: (value: TargetFilter) => void;
  columns: TableColumnItem[];
  onColumnVisibilityChange: (columnId: string, isVisible: boolean) => void;
  onColumnsReorder: (reordered: TableColumnItem[]) => void;
  onResetColumns: () => void;
  onShowAllColumns: () => void;
}) {
  const { t } = useTranslation();
  const statusFilterOptions: SelectOption<StatusFilter>[] = [
    { value: 'all', label: t('mods.toolbar.allStatuses') },
    { value: 'up_to_date', label: t('mods.syncStatus.upToDate') },
    { value: 'update_available', label: t('mods.syncStatus.updateAvailable') },
    { value: 'not_synced', label: t('mods.syncStatus.notSynced') },
    { value: 'local', label: t('mods.syncStatus.local') },
  ];
  const targetFilterOptions: SelectOption<TargetFilter>[] = [
    { value: 'all', label: t('mods.toolbar.allTargets') },
    { value: 'client_server', label: t('mods.targets.clientServerFlag') },
    { value: 'server_only', label: t('mods.targets.serverOnlyFlag') },
  ];

  return (
    <div className="flex flex-col md:flex-row md:flex-wrap items-stretch md:items-end gap-3">
      <div className="flex-1 md:basis-full xl:basis-0">
        <Input
          aria-label={t('mods.toolbar.filterLabel')}
          placeholder={t('mods.toolbar.searchPlaceholder')}
          leftIcon={Search}
          value={searchQuery}
          onChange={e => onSearchChange(e.target.value)}
        />
      </div>
      <div className="w-full md:w-52">
        <Select
          aria-label={t('mods.toolbar.statusFilterLabel')}
          options={statusFilterOptions}
          value={statusFilter}
          onChange={val => onStatusFilterChange(val ?? 'all')}
        />
      </div>
      <div className="w-full md:w-56">
        <Select
          aria-label={t('mods.toolbar.targetFilterLabel')}
          options={targetFilterOptions}
          value={targetFilter}
          onChange={val => onTargetFilterChange(val ?? 'all')}
        />
      </div>
      <div className="shrink-0 self-end md:self-auto">
        <TableColumnVisibility
          columns={columns}
          onColumnVisibilityChange={onColumnVisibilityChange}
          onColumnsReorder={onColumnsReorder}
          onReset={onResetColumns}
          onShowAll={onShowAllColumns}
        />
      </div>
    </div>
  );
}
