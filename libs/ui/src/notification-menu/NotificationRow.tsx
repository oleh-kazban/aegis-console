import { AlertCircle, AlertTriangle, CheckCircle2, Info, type LucideIcon, X } from 'lucide-react';

import { Button } from '../button/Button';
import { useUiMessages } from '../messages';
import { formatTimestamp } from '../utils';

import type { NotificationItem, NotificationSeverity } from './NotificationMenu.types';

const SEVERITY_CONFIG: Record<
  NotificationSeverity,
  { icon: LucideIcon; colorClass: string; bgClass: string }
> = {
  info: {
    icon: Info,
    colorClass: 'text-[var(--color-status-info)]',
    bgClass: 'bg-[var(--color-status-info-light)]',
  },
  success: {
    icon: CheckCircle2,
    colorClass: 'text-[var(--color-status-success)]',
    bgClass: 'bg-[var(--color-status-success-light)]',
  },
  warning: {
    icon: AlertTriangle,
    colorClass: 'text-[var(--color-status-warning)]',
    bgClass: 'bg-[var(--color-status-warning-light)]',
  },
  danger: {
    icon: AlertCircle,
    colorClass: 'text-[var(--color-status-danger)]',
    bgClass: 'bg-[var(--color-status-danger-light)]',
  },
};

interface NotificationRowProps {
  item: NotificationItem;
  onItemClick?: (item: NotificationItem) => void;
  onDismissItem?: (id: string) => void;
  onActionClose?: () => void;
}

export function NotificationRow({
  item,
  onItemClick,
  onDismissItem,
  onActionClose,
}: NotificationRowProps) {
  const messages = useUiMessages();
  const severity = item.severity ?? 'info';
  const config = SEVERITY_CONFIG[severity];
  const IconComponent = config.icon;
  const isUnread = !item.read;

  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {isUnread && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-[var(--color-primary)] shrink-0"
              aria-hidden="true"
            />
          )}
          <span
            className={`text-xs block truncate ${
              isUnread
                ? 'font-semibold text-[var(--color-text-main)]'
                : 'font-medium text-[var(--color-text-secondary)]'
            }`}
          >
            {item.title}
          </span>
        </div>
        <span className="text-micro text-[var(--color-text-muted)] font-normal shrink-0">
          {formatTimestamp(item.timestamp)}
        </span>
      </div>

      {item.description && (
        <p className="text-caption text-[var(--color-text-muted)] line-clamp-2 mt-0.5 leading-relaxed">
          {item.description}
        </p>
      )}
    </>
  );

  return (
    <div
      className={`group relative flex items-start gap-2.5 px-2.5 py-2 rounded-xl transition-colors ${
        isUnread
          ? 'bg-[var(--color-surface-subtle)] border border-[var(--color-border)] shadow-2xs hover:border-[var(--color-border-hover)]'
          : 'bg-transparent border border-transparent hover:bg-[var(--color-surface-subtle)]'
      }`}
    >
      <div
        className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center mt-0.5 ${config.bgClass} ${config.colorClass}`}
      >
        <IconComponent className="w-4 h-4" aria-hidden="true" />
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        {onItemClick ? (
          <button
            type="button"
            onClick={() => onItemClick(item)}
            className="block w-full text-left focus-visible:focus-ring rounded-lg cursor-pointer"
          >
            {content}
          </button>
        ) : (
          <div className="w-full">{content}</div>
        )}

        {item.actionLabel && item.onAction && (
          <button
            type="button"
            onClick={() => {
              item.onAction?.(item);
              onActionClose?.();
            }}
            className="mt-2 self-start inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-caption font-semibold bg-[var(--color-primary-light)] text-[var(--color-primary)] hover:bg-[var(--color-primary)] hover:text-[var(--color-primary-fg)] transition-colors cursor-pointer"
          >
            <span>{item.actionLabel}</span>
            <span aria-hidden="true">&rarr;</span>
          </button>
        )}
      </div>

      {onDismissItem && (
        <Button
          variant="ghost"
          icon={X}
          aria-label={messages.notificationMenu.dismissItem({ title: item.title })}
          onClick={() => onDismissItem(item.id)}
          className="h-6! w-6! min-h-6 min-w-6 shrink-0"
        />
      )}
    </div>
  );
}
