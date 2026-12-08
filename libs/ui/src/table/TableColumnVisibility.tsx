import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { ChevronDown, GripVertical, Lock, Search, SlidersHorizontal, X } from 'lucide-react';

import { Button } from '../button';
import { Checkbox } from '../checkbox';
import {
  type DropPosition,
  type SortableHandleDOMProps,
  type SortableItemDOMProps,
  useMergedRef,
  usePopup,
  useSortableList,
} from '../hooks';
import { useUiMessages } from '../messages';
import { PopupSurface } from '../popup/PopupSurface';

import { type TableColumnItem, type TableColumnVisibilityProps } from './Table.types';

interface ColumnRowTrailingIconProps {
  isLocked: boolean;
  canReorder: boolean;
  label: string;
  handleProps?: SortableHandleDOMProps;
}

function ColumnRowTrailingIcon({
  isLocked,
  canReorder,
  label,
  handleProps,
}: ColumnRowTrailingIconProps) {
  const messages = useUiMessages();

  if (isLocked) {
    return (
      <span title={messages.table.lockedColumn}>
        <Lock
          aria-label={messages.table.lockedColumn}
          className="w-3.5 h-3.5 text-[var(--color-text-muted)] opacity-60 shrink-0"
        />
      </span>
    );
  }

  if (canReorder && handleProps) {
    return (
      <button
        type="button"
        aria-label={messages.table.reorderColumn({ label })}
        title={messages.table.reorderHint({ label })}
        {...handleProps}
        className="p-1 -mr-1 rounded hover:bg-[var(--color-surface-hover)] focus-visible:focus-ring cursor-grab active:cursor-grabbing text-[var(--color-text-muted)] opacity-40 group-hover:opacity-80 shrink-0"
      >
        <GripVertical aria-hidden="true" className="w-3.5 h-3.5" />
      </button>
    );
  }

  return null;
}

function getDropIndicatorClass(dropIndicator: DropPosition | null): string {
  if (!dropIndicator) {
    return '';
  }
  return dropIndicator === 'above'
    ? 'border-t-2 border-[var(--color-primary)]'
    : 'border-b-2 border-[var(--color-primary)]';
}

interface ColumnItemRowProps {
  col: TableColumnItem;
  canReorder: boolean;
  isDragging: boolean;
  dropIndicator: DropPosition | null;
  itemProps: SortableItemDOMProps;
  handleProps?: SortableHandleDOMProps;
  onVisibilityChange: (columnId: string, isVisible: boolean) => void;
  idPrefix: string;
}

function ColumnItemRow({
  col,
  canReorder,
  isDragging,
  dropIndicator,
  itemProps,
  handleProps,
  onVisibilityChange,
  idPrefix,
}: ColumnItemRowProps) {
  const isLocked = col.canHide === false;
  const dropIndicatorClass = getDropIndicatorClass(dropIndicator);
  const draggingClass = isDragging ? 'opacity-40 bg-[var(--color-surface-subtle)]' : '';

  return (
    <div
      {...itemProps}
      // eslint-disable-next-line aegis/no-arbitrary-value -- transition property list, no token form
      className={`flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-[var(--color-surface-subtle)]/70 transition-[opacity,background-color] group ${dropIndicatorClass} ${draggingClass}`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <Checkbox
          id={`${idPrefix}-col-${col.id}`}
          checked={col.isVisible}
          disabled={isLocked}
          onChange={e => onVisibilityChange(col.id, e.target.checked)}
          label={col.label}
          className="text-xs"
        />
      </div>
      <ColumnRowTrailingIcon
        isLocked={isLocked}
        canReorder={canReorder}
        label={col.label}
        handleProps={handleProps}
      />
    </div>
  );
}

export function TableColumnVisibility({
  ref,
  columns,
  onColumnVisibilityChange,
  onColumnsReorder,
  onReset,
  onShowAll,
  triggerLabel,
  title,
  subtitle,
  alignment = 'end',
  searchPlaceholder,
  popupClassName = '',
  disabled = false,
}: TableColumnVisibilityProps) {
  const messages = useUiMessages();
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const menuId = useId();
  const searchInputId = `${menuId}-search`;

  const { isOpen, toggle, close, popupPosition, triggerRef, triggerProps, popupProps } =
    usePopup<HTMLButtonElement>(alignment, { role: 'dialog', id: menuId });

  useEffect(() => {
    if (isOpen) {
      searchInputRef.current?.focus();
    }
  }, [isOpen]);

  const [announcement, setAnnouncement] = useState('');
  const keyMovedIdRef = useRef<string | null>(null);

  // Only keyboard moves are announced: they set keyMovedIdRef first. Blocked moves never reach onReorder.
  const handleReorder = onColumnsReorder
    ? (next: TableColumnItem[]) => {
        onColumnsReorder(next);
        const index = next.findIndex(col => col.id === keyMovedIdRef.current);
        keyMovedIdRef.current = null;
        if (index !== -1) {
          setAnnouncement(
            messages.table.columnMoved({
              name: next[index].label,
              position: index + 1,
              total: next.length,
            }),
          );
        }
      }
    : undefined;

  const { getItemProps, getHandleProps, isItemDragging, getItemDropIndicator } =
    useSortableList<TableColumnItem>({
      items: columns,
      getId: col => col.id,
      onReorder: handleReorder,
      disabled: !onColumnsReorder || disabled,
      isItemLocked: col => col.canHide === false,
    });

  const getAnnouncingHandleProps = (id: string, isLocked: boolean): SortableHandleDOMProps => {
    const handleProps = getHandleProps(id, isLocked);
    return {
      ...handleProps,
      onKeyDown: event => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          setAnnouncement('');
          keyMovedIdRef.current = id;
        }
        handleProps.onKeyDown?.(event);
      },
    };
  };

  const handleButtonRef = useMergedRef(triggerRef, ref);

  const hiddenCount = useMemo(() => columns.filter(col => !col.isVisible).length, [columns]);

  const filteredColumns = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return columns;
    }
    return columns.filter(col => col.label.toLowerCase().includes(query));
  }, [columns, searchQuery]);

  const handleShowAll = () => {
    if (onShowAll) {
      onShowAll();
    } else {
      columns.forEach(col => {
        if (!col.isVisible && col.canHide !== false) {
          onColumnVisibilityChange(col.id, true);
        }
      });
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      triggerRef.current?.focus();
    }
  };

  const chevronClass = isOpen ? 'rotate-180' : '';

  return (
    <>
      <Button
        {...triggerProps}
        ref={handleButtonRef}
        type="button"
        variant="secondary"
        onClick={toggle}
        disabled={disabled}
      >
        <SlidersHorizontal
          aria-hidden="true"
          className="w-3.5 h-3.5 shrink-0 text-[var(--color-text-secondary)]"
        />
        <span>{triggerLabel ?? messages.table.columns}</span>
        {hiddenCount > 0 && (
          <span
            aria-label={messages.table.columnsHidden({ count: hiddenCount })}
            className="px-1.5 py-0.5 text-micro font-mono font-semibold rounded-full bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[var(--color-text-secondary)]"
          >
            {hiddenCount}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          className={`w-3.5 h-3.5 shrink-0 text-[var(--color-text-muted)] transition-transform duration-150 ${chevronClass}`}
        />
      </Button>

      {isOpen && (
        <PopupSurface
          {...popupProps}
          tabIndex={-1}
          aria-label={messages.table.toggleColumns}
          onKeyDown={handleKeyDown}
          style={{
            top: popupPosition?.top ?? 0,
            left: popupPosition?.left ?? 0,
            maxHeight: popupPosition?.maxHeight ?? 400,
            // Not `visibility: hidden`: a hidden field cannot take focus while the popup is placed.
            opacity: popupPosition ? undefined : 0,
            pointerEvents: popupPosition ? undefined : 'none',
          }}
          className={`w-72 p-3 overflow-hidden! flex flex-col gap-2.5 select-none ${popupClassName}`.trim()}
        >
          {/* Header matching Editor.png */}
          <div className="flex flex-col gap-0.5 px-0.5 pt-0.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--color-text-main)]">
                {title ?? messages.table.columnsTitle}
              </span>
              <span className="text-caption font-mono text-[var(--color-text-muted)]">
                {messages.table.columnsVisible({
                  visible: columns.length - hiddenCount,
                  total: columns.length,
                })}
              </span>
            </div>
            <p className="text-caption text-[var(--color-text-muted)]">
              {subtitle ?? messages.table.columnsSubtitle}
            </p>
          </div>

          {/* Search Input */}
          <div className="relative flex items-center">
            <Search
              aria-hidden="true"
              className="w-3.5 h-3.5 absolute left-2.5 text-[var(--color-text-muted)] pointer-events-none"
            />
            <input
              ref={searchInputRef}
              id={searchInputId}
              aria-label={messages.table.searchColumns}
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={searchPlaceholder ?? messages.table.columnsSearchPlaceholder}
              className="w-full pl-8 pr-7 py-1 text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 text-[var(--color-text-main)] placeholder:text-[var(--color-text-muted)] focus:focus-ring focus:border-[var(--color-primary)] transition-colors"
            />
            {searchQuery && (
              <Button
                variant="ghost"
                icon={X}
                onClick={() => setSearchQuery('')}
                aria-label={messages.table.clearColumnSearch}
                className="h-6! w-6! min-h-6 min-w-6 absolute right-0.5"
              />
            )}
          </div>

          {/* Column List */}
          <div className="max-h-60 overflow-y-auto space-y-0.5 py-0.5 pr-0.5">
            {filteredColumns.length === 0 ? (
              <div className="py-4 text-center text-xs text-[var(--color-text-muted)]">
                {messages.table.noColumns}
              </div>
            ) : (
              filteredColumns.map(col => {
                const isLocked = col.canHide === false;
                return (
                  <ColumnItemRow
                    key={col.id}
                    col={col}
                    canReorder={Boolean(onColumnsReorder)}
                    isDragging={isItemDragging(col.id)}
                    dropIndicator={getItemDropIndicator(col.id)}
                    itemProps={getItemProps(col.id, isLocked)}
                    handleProps={
                      onColumnsReorder ? getAnnouncingHandleProps(col.id, isLocked) : undefined
                    }
                    onVisibilityChange={onColumnVisibilityChange}
                    idPrefix={menuId}
                  />
                );
              })
            )}
          </div>

          {/* Footer Actions */}
          <div className="pt-2 border-t border-[var(--color-border)]/60 flex items-center justify-between text-xs px-1">
            <Button variant="text" onClick={handleShowAll}>
              {messages.table.showAll}
            </Button>
            {onReset && (
              <Button variant="text" onClick={onReset}>
                {messages.table.resetColumns}
              </Button>
            )}
          </div>

          <div role="status" className="sr-only">
            {announcement}
          </div>
        </PopupSurface>
      )}
    </>
  );
}
