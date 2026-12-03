import { Search } from 'lucide-react';

import {
  Input,
  Select,
  type SelectOption,
  type TableColumnItem,
  TableColumnVisibility,
} from '@aegis/ui';

import type { StatusFilter, TargetFilter } from '../hooks/useModsTableState';

const STATUS_FILTER_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: 'all', label: 'All sync statuses' },
  { value: 'up_to_date', label: 'Up to date' },
  { value: 'update_available', label: 'Update available' },
  { value: 'not_synced', label: 'Not synced' },
  { value: 'local', label: 'Local' },
];

const TARGET_FILTER_OPTIONS: SelectOption<TargetFilter>[] = [
  { value: 'all', label: 'All targets' },
  { value: 'client_server', label: 'Client & Server (-mod=)' },
  { value: 'server_only', label: 'Server Only (-serverMod=)' },
];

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
  return (
    <div className="flex flex-col md:flex-row items-stretch md:items-end gap-3">
      <div className="flex-1">
        <Input
          aria-label="Filter mods"
          placeholder="Search by mod name, @folder, or Workshop ID..."
          leftIcon={Search}
          value={searchQuery}
          onChange={e => onSearchChange(e.target.value)}
        />
      </div>
      <div className="w-full md:w-52">
        <Select
          aria-label="Filter by sync status"
          options={STATUS_FILTER_OPTIONS}
          value={statusFilter}
          onChange={val => onStatusFilterChange(val ?? 'all')}
        />
      </div>
      <div className="w-full md:w-56">
        <Select
          aria-label="Filter by load target"
          options={TARGET_FILTER_OPTIONS}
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
