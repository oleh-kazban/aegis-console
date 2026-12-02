import { Button } from '../button/Button';
import { useUiMessages } from '../messages';

import { type TableBulkActionsProps } from './Table.types';

export function TableBulkActions({
  ref,
  selectedCount,
  children,
  onClearSelection,
  clearLabel = 'Clear selection',
  className = '',
  ...props
}: TableBulkActionsProps) {
  const messages = useUiMessages();

  if (selectedCount <= 0) {
    return null;
  }

  return (
    <div
      ref={ref}
      role="region"
      aria-label={messages.table.bulkActions}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-2.5 bg-[var(--color-primary-light)] border-y border-[var(--color-primary-border)] text-xs font-sans transition-colors ${className}`.trim()}
      {...props}
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 min-w-0">
        <span
          role="status"
          aria-live="polite"
          className="font-semibold text-[var(--color-primary)] whitespace-nowrap"
        >
          {selectedCount} {selectedCount === 1 ? 'item' : 'items'} selected
        </span>

        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>

      {onClearSelection && (
        <Button variant="text" onClick={onClearSelection} className="shrink-0">
          {clearLabel}
        </Button>
      )}
    </div>
  );
}
