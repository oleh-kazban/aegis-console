import {
  cloneElement,
  type FocusEvent,
  isValidElement,
  type PointerEvent,
  type Ref,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useMergedRef } from '../hooks/useMergedRef';
import { useOverlayHost } from '../overlay-host';

import { TOOLTIP_CLOSE_DELAY_MS, TOOLTIP_OPEN_DELAY_MS } from './tooltip.constants';
import type { TooltipProps } from './Tooltip.types';
import { calculateTooltipPosition, type TooltipCoordinates } from './tooltip.utils';

interface TriggerProps {
  ref?: Ref<HTMLElement>;
  'aria-describedby'?: string;
  onPointerEnter?: (event: PointerEvent<HTMLElement>) => void;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onTouchStart?: (event: SyntheticEvent<HTMLElement>) => void;
  onMouseEnter?: (event: SyntheticEvent<HTMLElement>) => void;
  onMouseLeave?: (event: SyntheticEvent<HTMLElement>) => void;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
}

export function Tooltip({
  content,
  placement = 'top',
  delay = TOOLTIP_OPEN_DELAY_MS,
  disabled = false,
  className = '',
  children,
}: TooltipProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoordinates | null>(null);

  const tooltipId = useId();
  const triggerRef = useRef<HTMLElement | null>(null);
  const isTouchRef = useRef(false);
  const host = useOverlayHost();
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  }, []);

  const showTooltip = useCallback(
    (immediate = false) => {
      clearCloseTimer();
      clearTimer();
      if (disabled || !content) return;

      if (immediate || delay === 0) {
        setIsOpen(true);
      } else {
        timeoutRef.current = setTimeout(() => {
          setIsOpen(true);
        }, delay);
      }
    },
    [clearCloseTimer, clearTimer, content, delay, disabled],
  );

  const hideTooltip = useCallback(() => {
    clearTimer();
    clearCloseTimer();
    setIsOpen(false);
    setCoords(null);
  }, [clearCloseTimer, clearTimer]);

  const scheduleHide = useCallback(() => {
    clearTimer();
    clearCloseTimer();
    closeTimeoutRef.current = setTimeout(() => {
      setIsOpen(false);
      setCoords(null);
    }, TOOLTIP_CLOSE_DELAY_MS);
  }, [clearCloseTimer, clearTimer]);

  const isVisible = isOpen && !disabled;

  useEffect(() => {
    if (disabled) {
      clearTimer();
      clearCloseTimer();
    }
  }, [disabled, clearTimer, clearCloseTimer]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || !tooltipRef.current) return;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const tooltipRect = tooltipRef.current.getBoundingClientRect();

    const newCoords = calculateTooltipPosition(triggerRect, tooltipRect, placement);
    setCoords(newCoords);
  }, [placement]);

  useLayoutEffect(() => {
    if (isVisible) {
      updatePosition();
    }
  }, [isVisible, updatePosition]);

  useEffect(() => {
    if (!isVisible) return;

    const handleScrollOrResize = () => {
      updatePosition();
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isVisible, updatePosition]);

  useEffect(() => {
    return () => {
      clearTimer();
      clearCloseTimer();
    };
  }, [clearTimer, clearCloseTimer]);

  useEffect(() => {
    if (!isVisible) return;

    const handleDocumentKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        hideTooltip();
      }
    };

    document.addEventListener('keydown', handleDocumentKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleDocumentKeyDown, true);
    };
  }, [isVisible, hideTooltip]);

  const child = isValidElement<TriggerProps>(children) ? children : null;
  const mergedRef = useMergedRef<HTMLElement>(triggerRef, child?.props.ref);

  if (!child) return children;

  const own = child.props;
  const existingDescribedBy = own['aria-describedby'];
  const computedDescribedBy = isVisible
    ? [existingDescribedBy, tooltipId].filter(Boolean).join(' ')
    : existingDescribedBy;

  const shouldRenderTooltip = isVisible && Boolean(content);

  const markPointer = (event: PointerEvent<HTMLElement>) => {
    isTouchRef.current = event.pointerType === 'touch';
    if (isTouchRef.current) hideTooltip();
  };

  return (
    <>
      {/* eslint-disable-next-line react-hooks/refs -- the refs are read in event handlers only */}
      {cloneElement(child, {
        ref: mergedRef,
        'aria-describedby': computedDescribedBy,
        onPointerEnter: (event: PointerEvent<HTMLElement>) => {
          own.onPointerEnter?.(event);
          markPointer(event);
        },
        onPointerDown: (event: PointerEvent<HTMLElement>) => {
          own.onPointerDown?.(event);
          markPointer(event);
        },
        onTouchStart: (event: SyntheticEvent<HTMLElement>) => {
          own.onTouchStart?.(event);
          isTouchRef.current = true;
          hideTooltip();
        },
        // The compatibility mouseenter that follows a touch must not open the tooltip.
        onMouseEnter: (event: SyntheticEvent<HTMLElement>) => {
          own.onMouseEnter?.(event);
          if (!isTouchRef.current) showTooltip(false);
        },
        onMouseLeave: (event: SyntheticEvent<HTMLElement>) => {
          own.onMouseLeave?.(event);
          scheduleHide();
        },
        onFocus: (event: FocusEvent<HTMLElement>) => {
          own.onFocus?.(event);
          // A touch tap focuses the control too; only keyboard focus opens the tooltip.
          if (!isTouchRef.current) showTooltip(true);
        },
        onBlur: (event: FocusEvent<HTMLElement>) => {
          own.onBlur?.(event);
          isTouchRef.current = false;
          hideTooltip();
        },
      })}

      {shouldRenderTooltip &&
        createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            data-placement={coords?.placement ?? placement}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleHide}
            style={{
              position: 'fixed',
              top: coords ? `${coords.top}px` : '-9999px',
              left: coords ? `${coords.left}px` : '-9999px',
              opacity: coords ? 1 : 0,
            }}
            className={`z-[var(--z-popup)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-main)] bg-[var(--color-surface-elevated)] border border-[var(--color-border)] rounded-md shadow-[var(--shadow-dropdown)] select-none transition-opacity duration-150 ${className}`.trim()}
          >
            {content}
          </div>,
          host,
        )}
    </>
  );
}
