import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { Search } from 'lucide-react';

import {
  Input,
  type TableColumnItem,
  TableColumnVisibility,
  TabList,
  Tabs,
  TabTrigger,
} from '@aegis/ui';

import type { PlayerFilter } from './players.rows';

const FILTER_IDS: readonly PlayerFilter[] = ['all', 'online', 'offline', 'banned', 'whitelisted'];

export function PlayersToolbar({
  searchRef,
  search,
  onSearchChange,
  filter,
  onFilterChange,
  columns,
  onColumnVisibilityChange,
  onColumnsReorder,
  onResetColumns,
  onShowAllColumns,
}: {
  searchRef: Ref<HTMLInputElement>;
  search: string;
  onSearchChange: (value: string) => void;
  filter: PlayerFilter;
  onFilterChange: (value: PlayerFilter) => void;
  columns: TableColumnItem[];
  onColumnVisibilityChange: (columnId: string, isVisible: boolean) => void;
  onColumnsReorder: (reordered: TableColumnItem[]) => void;
  onResetColumns: () => void;
  onShowAllColumns: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col md:flex-row md:flex-wrap items-stretch md:items-end gap-3">
      <div className="flex-1 md:basis-full xl:basis-0">
        <Input
          ref={searchRef}
          aria-label={t('players.searchLabel')}
          placeholder={t('players.searchPlaceholder')}
          leftIcon={Search}
          value={search}
          onChange={e => onSearchChange(e.target.value)}
        />
      </div>
      <div className="min-w-0">
        <Tabs
          value={filter}
          onChange={next => onFilterChange(next as PlayerFilter)}
          variant="segmented"
        >
          <TabList aria-label={t('players.filters.label')}>
            {FILTER_IDS.map(id => (
              <TabTrigger key={id} value={id}>
                {t(`players.filters.${id}`)}
              </TabTrigger>
            ))}
          </TabList>
        </Tabs>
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
