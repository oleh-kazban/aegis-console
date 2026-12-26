import { useMemo } from 'react';

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

import { EmptyState } from '../empty-state/EmptyState';
import { useUiMessages } from '../messages';
import { Skeleton } from '../skeleton/Skeleton';

import {
  type TableAlign,
  type TableBodyProps,
  type TableCaptionProps,
  type TableCellProps,
  type TableEmptyProps,
  type TableFooterProps,
  type TableHeaderProps,
  type TableHeadProps,
  type TableProps,
  type TableRowProps,
  type TableSortDirection,
} from './Table.types';
import { TableContext, useTableContext } from './TableContext';

function getTextAlignmentClass(align: TableAlign = 'left'): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

function getFlexJustifyClass(align: TableAlign = 'left'): string {
  if (align === 'center') return 'justify-center';
  if (align === 'right') return 'justify-end';
  return 'justify-start';
}

function getRowSelectionClass(isSelected: boolean, striped: boolean): string {
  if (isSelected) {
    return 'bg-[var(--color-primary)]/5 hover:bg-[var(--color-primary)]/10';
  }
  if (striped) {
    return 'odd:bg-transparent even:bg-[var(--color-surface-subtle)]/30 hover:bg-[var(--color-surface-subtle)]/60';
  }
  return 'hover:bg-[var(--color-surface-subtle)]/50';
}

function getAriaSort(sortDirection: TableSortDirection): 'ascending' | 'descending' | 'none' {
  if (sortDirection === 'asc') return 'ascending';
  if (sortDirection === 'desc') return 'descending';
  return 'none';
}

function renderSortIcon(sortDirection: TableSortDirection) {
  if (sortDirection === 'asc') {
    return (
      <ArrowUp aria-hidden="true" className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
    );
  }
  if (sortDirection === 'desc') {
    return (
      <ArrowDown aria-hidden="true" className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
    );
  }
  return (
    <ArrowUpDown
      aria-hidden="true"
      className="w-3.5 h-3.5 text-[var(--color-text-muted)] opacity-60 group-hover:opacity-100 transition-opacity shrink-0"
    />
  );
}

export function Table({
  ref,
  containerRef,
  density = 'comfortable',
  striped = false,
  variant = 'standalone',
  containerClassName = '',
  className = '',
  children,
  'aria-label': ariaLabel,
  ...props
}: TableProps) {
  const messages = useUiMessages();
  const contextValue = useMemo(() => ({ density, striped }), [density, striped]);

  const containerVariantClass =
    variant === 'embedded'
      ? 'border-y border-[var(--color-border)] bg-transparent'
      : 'rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]';

  return (
    <TableContext.Provider value={contextValue}>
      <div
        ref={containerRef}
        className={`w-full overflow-hidden ${containerVariantClass} ${containerClassName}`.trim()}
      >
        <div
          role="region"
          aria-label={ariaLabel ?? messages.table.scrollable}
          tabIndex={0} // NOSONAR: a scrollable area must be reachable by keyboard
          className="relative w-full overflow-x-auto focus-visible:focus-inset-ring"
        >
          <table
            ref={ref}
            className={`w-full caption-bottom text-xs font-sans border-collapse text-left ${className}`.trim()}
            {...props}
          >
            {children}
          </table>
        </div>
      </div>
    </TableContext.Provider>
  );
}

export function TableHeader({ ref, className = '', children, ...props }: TableHeaderProps) {
  return (
    <thead
      ref={ref}
      className={`bg-[var(--color-surface-subtle)] border-b border-[var(--color-border)] ${className}`.trim()}
      {...props}
    >
      {children}
    </thead>
  );
}

export function TableBody({
  ref,
  isLoading = false,
  loadingRows = 5,
  loadingColumns = 1,
  className = '',
  children,
  ...props
}: TableBodyProps) {
  const messages = useUiMessages();
  return (
    <tbody
      ref={ref}
      aria-busy={isLoading || undefined}
      className={`divide-y divide-[var(--color-border-subtle)] ${className}`.trim()}
      {...props}
    >
      {isLoading
        ? Array.from({ length: loadingRows }, (_, index) => (
            <tr key={index}>
              <TableCell colSpan={loadingColumns}>
                {index === 0 && (
                  <span role="status" className="sr-only">
                    {messages.table.loading}
                  </span>
                )}
                <Skeleton decorative />
              </TableCell>
            </tr>
          ))
        : children}
    </tbody>
  );
}

export function TableFooter({ ref, className = '', children, ...props }: TableFooterProps) {
  return (
    <tfoot
      ref={ref}
      className={`border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-medium text-[var(--color-text-secondary)] ${className}`.trim()}
      {...props}
    >
      {children}
    </tfoot>
  );
}

export function TableRow({
  ref,
  isSelected = false,
  isClickable = false,
  className = '',
  children,
  ...props
}: TableRowProps) {
  const { striped } = useTableContext();
  const selectionClass = getRowSelectionClass(isSelected, striped);
  const cursorClass = isClickable ? 'cursor-pointer' : '';

  return (
    <tr
      ref={ref}
      className={`transition-colors border-b border-[var(--color-border-subtle)] last:border-b-0 ${selectionClass} ${cursorClass} ${className}`.trim()}
      {...props}
    >
      {children}
    </tr>
  );
}

export function TableHead({
  ref,
  align = 'left',
  sortDirection = 'none',
  onSort,
  className = '',
  children,
  ...props
}: TableHeadProps) {
  const { density } = useTableContext();
  const paddingClass = density === 'compact' ? 'py-2 px-3' : 'py-3 px-3.5';
  const textAlignClass = getTextAlignmentClass(align);
  const justifyClass = getFlexJustifyClass(align);
  const isSortable = Boolean(onSort);
  const ariaSort = isSortable ? getAriaSort(sortDirection) : undefined;

  const label = (
    <>
      <span>{children}</span>
      {isSortable && renderSortIcon(sortDirection)}
    </>
  );

  return (
    <th
      ref={ref}
      scope="col"
      aria-sort={ariaSort}
      {...props}
      className={`font-semibold text-xs text-[var(--color-text-secondary)] select-none whitespace-nowrap ${paddingClass} first:pl-5 last:pr-5 ${textAlignClass} ${className}`.trim()}
    >
      {isSortable ? (
        <button
          type="button"
          onClick={onSort}
          className={`group flex w-full items-center gap-1.5 cursor-pointer font-semibold hover:text-[var(--color-text-main)] transition-colors focus-visible:focus-ring ${justifyClass}`}
        >
          {label}
        </button>
      ) : (
        <div className={`flex items-center gap-1.5 ${justifyClass}`}>{label}</div>
      )}
    </th>
  );
}

export function TableCell({
  ref,
  align = 'left',
  className = '',
  children,
  ...props
}: TableCellProps) {
  const { density } = useTableContext();
  const paddingClass = density === 'compact' ? 'py-2 px-3' : 'py-3 px-3.5';
  const textAlignClass = getTextAlignmentClass(align);

  return (
    <td
      ref={ref}
      className={`align-middle text-xs font-sans text-[var(--color-text-main)] ${paddingClass} first:pl-5 last:pr-5 ${textAlignClass} ${className}`.trim()}
      {...props}
    >
      {children}
    </td>
  );
}

export function TableCaption({ ref, className = '', children, ...props }: TableCaptionProps) {
  return (
    <caption
      ref={ref}
      className={`mt-4 text-xs text-[var(--color-text-muted)] text-left ${className}`.trim()}
      {...props}
    >
      {children}
    </caption>
  );
}

export function TableEmpty({
  ref,
  colSpan,
  icon,
  title,
  description,
  action,
  className = '',
  ...props
}: TableEmptyProps) {
  const messages = useUiMessages();
  return (
    <tr className="hover:bg-transparent">
      <td ref={ref} colSpan={colSpan} className={`px-4 text-center ${className}`.trim()} {...props}>
        <EmptyState
          compact
          icon={icon}
          title={title === undefined ? messages.table.noRecords : title}
          titleAs="h5"
          description={description}
          action={action}
        />
      </td>
    </tr>
  );
}
