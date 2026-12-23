import { useTranslation } from 'react-i18next';

import { Box, Plus } from 'lucide-react';

import type { BackgroundTaskItemDto, ServerModDto } from '@aegis/api-contracts';
import {
  Button,
  Table,
  TableBody,
  TableCell,
  type TableColumnItem,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
  type TableSortDirection,
  type useSortableList,
} from '@aegis/ui';

import type { ModColumnId, ModSortKey, ModSortState } from '../mods.columns';
import {
  MOD_COLUMN_REGISTRY,
  type ModCellContext,
  type SortableItemProps,
} from '../mods.table-columns';

function ModsEmptyRow({
  colSpan,
  hasAnyMods,
  isServerLocked,
  onOpenAddModal,
}: {
  colSpan: number;
  hasAnyMods: boolean;
  isServerLocked: boolean;
  onOpenAddModal: () => void;
}) {
  const { t } = useTranslation();
  return (
    <TableEmpty
      colSpan={colSpan}
      icon={<Box className="w-5 h-5" />}
      title={hasAnyMods ? t('mods.table.emptyFilteredTitle') : t('mods.table.emptyTitle')}
      description={
        hasAnyMods ? t('mods.table.emptyFilteredDescription') : t('mods.table.emptyDescription')
      }
      action={
        !hasAnyMods ? (
          <Button
            variant="primary"
            leftIcon={Plus}
            disabled={isServerLocked}
            onClick={onOpenAddModal}
          >
            {t('mods.header.addMod')}
          </Button>
        ) : undefined
      }
    />
  );
}

function getDropBorderClass(dropIndicator: 'above' | 'below' | null): string {
  if (dropIndicator === 'above') return 'border-t-2 border-t-[var(--color-primary)]';
  if (dropIndicator === 'below') return 'border-b-2 border-b-[var(--color-primary)]';
  return '';
}

interface ModTableRowProps extends ModCellContext {
  visibleColumns: TableColumnItem[];
  isDragging: boolean;
  dropIndicator: 'above' | 'below' | null;
  itemProps: SortableItemProps;
}

function ModTableRow({
  visibleColumns,
  mod,
  index,
  totalMods,
  isServerLocked,
  isWorkshopReady,
  isReplaceDisabled,
  canReorder,
  stageItem,
  now,
  isDragging,
  dropIndicator,
  itemProps,
  handleProps,
  onToggleEnabled,
  onEdit,
  onMarkSynced,
  onDownload,
  onVerify,
  onReplaceRealFolder,
  onMoveUp,
  onMoveDown,
  onDelete,
}: ModTableRowProps) {
  const dropBorderClass = getDropBorderClass(dropIndicator);
  const cellContext: ModCellContext = {
    mod,
    index,
    totalMods,
    isServerLocked,
    isWorkshopReady,
    isReplaceDisabled,
    canReorder,
    stageItem,
    now,
    handleProps,
    onToggleEnabled,
    onEdit,
    onMarkSynced,
    onDownload,
    onVerify,
    onReplaceRealFolder,
    onMoveUp,
    onMoveDown,
    onDelete,
  };

  return (
    <TableRow
      {...itemProps}
      className={`${isDragging ? 'opacity-50' : ''} ${dropBorderClass}`.trim()}
    >
      {visibleColumns.map(col => {
        const def = MOD_COLUMN_REGISTRY[col.id as ModColumnId];
        return (
          <TableCell key={col.id} align={def.align} className={def.cellClassName}>
            {def.renderCell(cellContext)}
          </TableCell>
        );
      })}
    </TableRow>
  );
}

export function ModsTable({
  visibleColumns,
  sortState,
  onSort,
  mods,
  totalMods,
  hasAnyMods,
  isServerLocked,
  isWorkshopReady,
  isReplaceDisabled,
  canReorder,
  sortable,
  stageItems,
  now,
  onToggleEnabled,
  onEdit,
  onMarkSynced,
  onDownload,
  onVerify,
  onReplaceRealFolder,
  onMoveUp,
  onMoveDown,
  onDelete,
  onOpenAddModal,
}: {
  visibleColumns: TableColumnItem[];
  sortState: ModSortState;
  onSort: (key: ModSortKey) => void;
  mods: ServerModDto[];
  totalMods: number;
  hasAnyMods: boolean;
  isServerLocked: boolean;
  isWorkshopReady?: boolean;
  isReplaceDisabled?: boolean;
  canReorder: boolean;
  sortable: ReturnType<typeof useSortableList<ServerModDto>>;
  /** Per-mod stage of the running task, by mod id. */
  stageItems?: ReadonlyMap<string, BackgroundTaskItemDto>;
  now?: number;
  onToggleEnabled: (mod: ServerModDto, enabled: boolean) => void;
  onEdit: (mod: ServerModDto) => void;
  onMarkSynced: (mod: ServerModDto) => void;
  onDownload?: (mod: ServerModDto) => void;
  onVerify?: (mod: ServerModDto) => void;
  onReplaceRealFolder?: (mod: ServerModDto) => void;
  onMoveUp: (mod: ServerModDto) => void;
  onMoveDown: (mod: ServerModDto) => void;
  onDelete: (mod: ServerModDto) => void;
  onOpenAddModal: () => void;
}) {
  const { t } = useTranslation();
  const { isItemDragging, getItemDropIndicator, getItemProps, getHandleProps } = sortable;

  return (
    <Table aria-label={t('mods.table.label')}>
      <TableHeader>
        <TableRow>
          {visibleColumns.map(col => {
            const def = MOD_COLUMN_REGISTRY[col.id as ModColumnId];
            const { sortKey } = def;
            const sortDirection: TableSortDirection =
              sortKey && sortState.key === sortKey ? sortState.direction : 'none';

            return (
              <TableHead
                key={col.id}
                align={def.align}
                className={def.headClassName}
                sortDirection={sortDirection}
                onSort={sortKey ? () => onSort(sortKey) : undefined}
              >
                {def.label}
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>
      <TableBody loadingColumns={visibleColumns.length}>
        {mods.length === 0 ? (
          <ModsEmptyRow
            colSpan={visibleColumns.length}
            hasAnyMods={hasAnyMods}
            isServerLocked={isServerLocked}
            onOpenAddModal={onOpenAddModal}
          />
        ) : (
          mods.map((mod, idx) => (
            <ModTableRow
              key={mod.id}
              visibleColumns={visibleColumns}
              mod={mod}
              index={idx}
              totalMods={totalMods}
              isServerLocked={isServerLocked}
              isWorkshopReady={isWorkshopReady}
              isReplaceDisabled={isReplaceDisabled}
              canReorder={canReorder}
              stageItem={stageItems?.get(mod.id)}
              now={now}
              isDragging={isItemDragging(mod.id)}
              dropIndicator={getItemDropIndicator(mod.id)}
              itemProps={getItemProps(mod.id)}
              handleProps={getHandleProps(mod.id)}
              onToggleEnabled={enabled => onToggleEnabled(mod, enabled)}
              onEdit={() => onEdit(mod)}
              onMarkSynced={() => onMarkSynced(mod)}
              onDownload={onDownload ? () => onDownload(mod) : undefined}
              onVerify={onVerify ? () => onVerify(mod) : undefined}
              onReplaceRealFolder={onReplaceRealFolder ? () => onReplaceRealFolder(mod) : undefined}
              onMoveUp={() => onMoveUp(mod)}
              onMoveDown={() => onMoveDown(mod)}
              onDelete={() => onDelete(mod)}
            />
          ))
        )}
      </TableBody>
    </Table>
  );
}
