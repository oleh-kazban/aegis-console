import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

export type Alignment = 'start' | 'end';
export type Placement = 'top' | 'bottom';

export interface PopupPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  maxWidth: number;
  placement: Placement;
}

type PopupRole = 'listbox' | 'menu' | 'dialog' | 'tree' | 'grid';

export interface UsePopupOptions {
  /** Popup role; it is also the trigger's `aria-haspopup` value. The trigger defaults to listbox. */
  role?: PopupRole;
  /** Popup id; a generated one is used when omitted. */
  id?: string;
}

const POPUP_GAP = 8;
const VIEWPORT_PADDING = 8;

export function usePopup<TTrigger extends HTMLElement = HTMLButtonElement>(
  alignment: Alignment = 'start',
  options: UsePopupOptions = {},
) {
  const { role, id } = options;
  const generatedId = useId();
  const popupId = id ?? generatedId;
  const [isOpen, setIsOpen] = useState(false);
  const [popupPosition, setPopupPosition] = useState<PopupPosition | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<TTrigger>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => {
    setIsOpen(false);
    setPopupPosition(null);
  }, []);
  const toggle = useCallback(() => {
    if (isOpen) {
      close();
    } else {
      open();
    }
  }, [isOpen, close, open]);

  const updatePlacement = useCallback(() => {
    const trigger = triggerRef.current;
    const popup = popupRef.current;

    if (!trigger || !popup) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    const popupHeight = popup.scrollHeight;
    const availableAbove = Math.max(0, triggerRect.top - POPUP_GAP - VIEWPORT_PADDING);
    const availableBelow = Math.max(
      0,
      window.innerHeight - triggerRect.bottom - POPUP_GAP - VIEWPORT_PADDING,
    );
    const fitsAbove = popupHeight <= availableAbove;
    const fitsBelow = popupHeight <= availableBelow;
    const placement: Placement =
      fitsBelow || (!fitsAbove && availableBelow >= availableAbove) ? 'bottom' : 'top';
    const width = triggerRect.width;
    const maxHeight = placement === 'bottom' ? availableBelow : availableAbove;
    const renderedHeight = Math.min(popupHeight, maxHeight);
    const maxWidth = Math.max(0, window.innerWidth - 2 * VIEWPORT_PADDING);
    const measuredPopupWidth = popup.offsetWidth > 0 ? popup.offsetWidth : popupRect.width;
    const effectivePopupWidth = measuredPopupWidth > 0 ? measuredPopupWidth : triggerRect.width;
    const preferredLeft =
      alignment === 'start' ? triggerRect.left : triggerRect.right - effectivePopupWidth;
    const maxLeft = Math.max(
      VIEWPORT_PADDING,
      window.innerWidth - effectivePopupWidth - VIEWPORT_PADDING,
    );
    const left = Math.min(Math.max(VIEWPORT_PADDING, preferredLeft), maxLeft);
    const top =
      placement === 'bottom'
        ? triggerRect.bottom + POPUP_GAP
        : triggerRect.top - POPUP_GAP - renderedHeight;

    setPopupPosition(prev => {
      if (
        prev &&
        prev.top === top &&
        prev.left === left &&
        prev.width === width &&
        prev.maxHeight === maxHeight &&
        prev.maxWidth === maxWidth &&
        prev.placement === placement
      ) {
        return prev;
      }

      return { top, left, width, maxHeight, maxWidth, placement };
    });
  }, [alignment]);

  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }

    updatePlacement();
    window.addEventListener('resize', updatePlacement);
    window.addEventListener('scroll', updatePlacement, true);

    const resizeObserver = new ResizeObserver(() => {
      updatePlacement();
    });

    if (triggerRef.current) {
      resizeObserver.observe(triggerRef.current);
    }
    if (popupRef.current) {
      resizeObserver.observe(popupRef.current);
    }

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updatePlacement);
      window.removeEventListener('scroll', updatePlacement, true);
    };
  }, [isOpen, updatePlacement]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleOutsideInteraction = (event: Event) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target) &&
        !popupRef.current?.contains(event.target)
      ) {
        close();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Keeps an enclosing native dialog from also closing on this Escape.
        event.preventDefault();
        close();
        const target = triggerRef.current;
        if (target) {
          if (typeof target.focus === 'function' && target.tabIndex >= 0) {
            target.focus();
          } else {
            const focusable =
              target.querySelector<HTMLElement>(
                'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
              ) ??
              target.querySelector<HTMLElement>(
                'button:not([disabled]), [tabindex="0"]:not([disabled])',
              );
            focusable?.focus();
          }
        }
      }
    };

    document.addEventListener('pointerdown', handleOutsideInteraction);
    document.addEventListener('focusin', handleOutsideInteraction);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteraction);
      document.removeEventListener('focusin', handleOutsideInteraction);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, close]);

  return {
    isOpen,
    open,
    close,
    toggle,
    popupPosition: isOpen ? popupPosition : null,
    containerRef,
    triggerRef,
    popupRef,
    updatePosition: updatePlacement,
    triggerProps: {
      ref: triggerRef,
      'aria-expanded': isOpen,
      'aria-haspopup': role ?? 'listbox',
      ...(isOpen ? { 'aria-controls': popupId } : {}),
    },
    popupProps: { ref: popupRef, id: popupId, role },
  };
}
