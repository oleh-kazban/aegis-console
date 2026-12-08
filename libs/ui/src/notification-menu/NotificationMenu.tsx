import { type KeyboardEvent as ReactKeyboardEvent, useEffect } from 'react';

import { Bell, BellOff, Check } from 'lucide-react';

import { EmptyState } from '../empty-state/EmptyState';
import { type Alignment, type PopupPosition, useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { PopupSurface } from '../popup/PopupSurface';

import type { NotificationMenuProps } from './NotificationMenu.types';
import { NotificationRow } from './NotificationRow';

interface NotificationHeaderProps {
  unreadCount: number;
  onMarkAllAsRead?: () => void;
}

function NotificationHeader({ unreadCount, onMarkAllAsRead }: NotificationHeaderProps) {
  const messages = useUiMessages();
  return (
    <div className="flex items-center justify-between px-3.5 py-3 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface)]">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-[var(--color-text-main)] tracking-tight">
          {messages.notificationMenu.title}
        </span>
        {unreadCount > 0 && (
          <span className="px-2 py-0.5 rounded-full text-micro font-semibold bg-[var(--color-primary-light)] text-[var(--color-primary)]">
            {messages.notificationMenu.newCount({ count: unreadCount })}
          </span>
        )}
      </div>

      {unreadCount > 0 && onMarkAllAsRead && (
        <button
          type="button"
          onClick={onMarkAllAsRead}
          className="flex items-center gap-1.5 text-caption font-medium text-[var(--color-text-muted)] hover:text-[var(--color-primary)] transition-colors focus-visible:focus-ring rounded cursor-pointer"
        >
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- icon stroke weight, no token form */}
          <Check className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
          <span>{messages.notificationMenu.markAllRead}</span>
        </button>
      )}
    </div>
  );
}

function NotificationEmptyState({
  emptyText,
  emptyDescription,
}: {
  emptyText?: string;
  emptyDescription?: string;
}) {
  const messages = useUiMessages();
  return (
    <EmptyState
      compact
      titleAs="h5"
      className="select-none"
      icon={<BellOff className="w-5 h-5 opacity-60" />}
      title={emptyText ?? messages.notificationMenu.empty}
      description={emptyDescription ?? messages.notificationMenu.emptyDescription}
    />
  );
}

function getPopupTransformOrigin(
  popupPosition: PopupPosition | null,
  alignment: Alignment,
): string | undefined {
  if (!popupPosition) {
    return undefined;
  }

  const vertical = popupPosition.placement === 'top' ? 'bottom' : 'top';
  const horizontal = alignment === 'end' ? 'right' : 'left';
  return `${vertical} ${horizontal}`;
}

export function NotificationMenu({
  ref,
  notifications,
  onItemClick,
  onMarkAllAsRead,
  onDismissItem,
  onViewAll,
  viewAllLabel,
  emptyText,
  emptyDescription,
  alignment = 'end',
  triggerIcon,
  ariaLabel,
  disabled = false,
  className = '',
  popupClassName = '',
}: NotificationMenuProps) {
  const messages = useUiMessages();

  const {
    isOpen,
    close,
    toggle,
    popupPosition,
    containerRef,
    triggerRef,
    popupRef,
    triggerProps,
    popupProps,
  } = usePopup(alignment, { role: 'dialog' });
  const isPositioned = popupPosition !== null;

  const handleTriggerRef = useMergedRef(triggerRef, ref);

  useEffect(() => {
    if (disabled && isOpen) {
      close();
    }
  }, [disabled, isOpen, close]);

  useEffect(() => {
    if (isOpen && isPositioned) {
      popupRef.current?.focus();
    }
  }, [isOpen, isPositioned, popupRef]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      triggerRef.current?.focus();
    }
  };

  const unreadCount = notifications.filter(n => !n.read).length;
  const shouldAnimateBell = unreadCount > 0 && !isOpen && !disabled;
  const computedAriaLabel =
    ariaLabel ??
    (unreadCount > 0
      ? messages.notificationMenu.trigger({ count: unreadCount })
      : messages.notificationMenu.triggerNoUnread);
  const transformOrigin = getPopupTransformOrigin(popupPosition, alignment);

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      <button
        {...triggerProps}
        ref={handleTriggerRef}
        type="button"
        aria-label={computedAriaLabel}
        disabled={disabled}
        onClick={toggle}
        className={`relative flex items-center justify-center h-9 w-9 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xs transition-colors hover:bg-[var(--color-surface-hover)] focus-visible:focus-ring disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
          isOpen ? 'bg-[var(--color-surface-hover)] border-[var(--color-border-hover)]' : ''
        } ${className}`.trim()}
      >
        <span
          className={`inline-flex items-center justify-center ${shouldAnimateBell ? 'animate-bell-ring' : ''}`.trim()}
        >
          {triggerIcon ?? (
            <Bell
              className="w-4 h-4 overflow-visible text-[var(--color-text-main)]"
              aria-hidden="true"
            />
          )}
        </span>

        {unreadCount > 0 && (
          <span
            className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-[var(--color-primary)] text-micro font-bold text-[var(--color-primary-fg)] shadow-xs ring-2 ring-[var(--color-surface)] pointer-events-none leading-none"
            aria-hidden="true"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <PopupSurface
          {...popupProps}
          animate={isPositioned}
          aria-label={ariaLabel ?? messages.notificationMenu.title}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          style={{
            top: popupPosition ? `${popupPosition.top}px` : '-9999px',
            left: popupPosition ? `${popupPosition.left}px` : '-9999px',
            visibility: isPositioned ? 'visible' : 'hidden',
            opacity: isPositioned ? 1 : 0,
            pointerEvents: isPositioned ? 'auto' : 'none',
            transformOrigin,
            maxWidth: popupPosition ? `${popupPosition.maxWidth}px` : undefined,
          }}
          // eslint-disable-next-line aegis/no-arbitrary-value -- viewport-bound width, no token form
          className={`w-[min(24rem,100vw-1rem)] overflow-hidden! select-none flex flex-col focus-visible:focus-ring ${popupClassName}`.trim()}
        >
          {/* Header */}
          <NotificationHeader unreadCount={unreadCount} onMarkAllAsRead={onMarkAllAsRead} />

          {/* Notification items list */}
          <div className="max-h-84 overflow-y-auto p-1.5 space-y-1">
            {notifications.length === 0 ? (
              <NotificationEmptyState emptyText={emptyText} emptyDescription={emptyDescription} />
            ) : (
              notifications.map(item => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  onItemClick={onItemClick}
                  onDismissItem={onDismissItem}
                  onActionClose={close}
                />
              ))
            )}
          </div>

          {/* Footer */}
          {onViewAll && (
            <div className="p-2 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface)]">
              <button
                type="button"
                onClick={onViewAll}
                className="w-full py-1.5 text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-primary)] hover:bg-[var(--color-surface-subtle)] transition-colors rounded-lg focus-visible:focus-ring cursor-pointer text-center"
              >
                {viewAllLabel ?? messages.notificationMenu.viewAll} &rarr;
              </button>
            </div>
          )}
        </PopupSurface>
      )}
    </div>
  );
}
