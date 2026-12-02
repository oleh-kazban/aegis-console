import { useId, useMemo } from 'react';

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

import { Button } from '../button/Button';
import { Select, type SelectOption } from '../select';

import { type PaginationProps } from './Pagination.types';
import { getPaginationItems } from './pagination.utils';

function renderDefaultItemCount(from: number, to: number, total: number) {
  if (total === 0) {
    return 'Showing 0 items';
  }
  return `Showing ${from.toLocaleString()} to ${to.toLocaleString()} of ${total.toLocaleString()} items`;
}

export function Pagination({
  ref,
  id,
  style,
  page,
  totalPages,
  onPageChange,
  totalItems,
  pageSize = 25,
  pageSizeOptions = [10, 25, 50, 100],
  onPageSizeChange,
  siblingCount = 1,
  showFirstLast = false,
  showPageSize = Boolean(onPageSizeChange),
  showItemCount = totalItems !== undefined,
  formatItemCount = renderDefaultItemCount,
  pageSizeLabel = 'Rows per page:',
  disabled = false,
  className = '',
  'aria-label': ariaLabel = 'Pagination Navigation',
}: PaginationProps) {
  const selectId = useId();

  const pageSizeSelectOptions: SelectOption<number>[] = useMemo(
    () => pageSizeOptions.map(size => ({ value: size, label: String(size) })),
    [pageSizeOptions],
  );

  const safePage = Math.max(1, Math.min(page, Math.max(1, totalPages)));

  const paginationItems = useMemo(
    () => getPaginationItems(safePage, totalPages, siblingCount),
    [safePage, totalPages, siblingCount],
  );

  const isFirstPage = safePage <= 1;
  const isLastPage = safePage >= totalPages || totalPages === 0;

  const fromItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const toItem =
    totalItems !== undefined ? Math.min(safePage * pageSize, totalItems) : safePage * pageSize;

  const navButtonDisabled = 'opacity-40 cursor-not-allowed';

  const go = (target: number) => {
    if (!disabled) onPageChange(target);
  };

  return (
    <nav
      ref={ref}
      id={id}
      style={style}
      role="navigation"
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center justify-between gap-4 text-xs font-sans text-[var(--color-text-secondary)] ${className}`.trim()}
    >
      <span role="status" aria-live="polite" className="sr-only">
        Page {safePage} of {Math.max(1, totalPages)}
      </span>

      {/* Left section: Item range counter */}
      {showItemCount && totalItems !== undefined ? (
        <div className="text-[var(--color-text-muted)] select-none shrink-0">
          {formatItemCount(fromItem, toItem, totalItems)}
        </div>
      ) : (
        <div />
      )}

      {/* Right section: Page size selector and page buttons */}
      <div className="flex flex-wrap items-center gap-4">
        {/* Rows per page selector */}
        {showPageSize && onPageSizeChange && (
          <div className="flex items-center gap-2">
            <label
              htmlFor={selectId}
              className="text-xs text-[var(--color-text-muted)] select-none shrink-0"
            >
              {pageSizeLabel}
            </label>
            <Select<number>
              id={selectId}
              value={pageSize}
              options={pageSizeSelectOptions}
              disabled={disabled}
              onChange={val => {
                if (val !== null) onPageSizeChange(val);
              }}
              aria-label={pageSizeLabel}
              containerClassName="w-20"
            />
          </div>
        )}

        {/* Navigation button group */}
        <div className="flex items-center gap-1">
          {/* Quick First page button */}
          {showFirstLast && (
            <Button
              icon={ChevronsLeft}
              onClick={() => go(1)}
              disabled={isFirstPage}
              aria-disabled={disabled || undefined}
              aria-label="Go to first page"
            />
          )}

          {/* Previous page button */}
          <Button
            icon={ChevronLeft}
            onClick={() => go(safePage - 1)}
            disabled={isFirstPage}
            aria-disabled={disabled || undefined}
            aria-label="Go to previous page"
          />

          {/* Numbered page buttons & Ellipses */}
          {paginationItems.map(item => {
            if (typeof item === 'string') {
              return (
                <span
                  key={item}
                  aria-hidden="true"
                  className="inline-flex items-center justify-center h-9 min-w-9 px-1 text-xs text-[var(--color-text-muted)] select-none"
                >
                  ...
                </span>
              );
            }

            const isCurrent = item === safePage;

            return (
              <button
                key={item}
                type="button"
                onClick={() => go(item)}
                aria-disabled={disabled || undefined}
                aria-current={isCurrent ? 'page' : undefined}
                aria-label={`Page ${item}`}
                className={`inline-flex items-center justify-center h-9 min-w-9 px-2 text-xs font-mono font-medium rounded-lg border transition-colors select-none focus-visible:focus-ring ${
                  isCurrent
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-fg)] shadow-xs font-semibold'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-main)] active:bg-[var(--color-surface-subtle)] cursor-pointer'
                } ${disabled ? navButtonDisabled : ''}`}
              >
                {item}
              </button>
            );
          })}

          {/* Next page button */}
          <Button
            icon={ChevronRight}
            onClick={() => go(safePage + 1)}
            disabled={isLastPage}
            aria-disabled={disabled || undefined}
            aria-label="Go to next page"
          />

          {/* Quick Last page button */}
          {showFirstLast && (
            <Button
              icon={ChevronsRight}
              onClick={() => go(totalPages)}
              disabled={isLastPage}
              aria-disabled={disabled || undefined}
              aria-label="Go to last page"
            />
          )}
        </div>
      </div>
    </nav>
  );
}
