import { type RefObject, useCallback, useEffect, useLayoutEffect, useState } from 'react';

import type { TabsVariant } from './Tabs.types';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const UNDERLINE_HEIGHT = 2;

function readActiveTab(list: HTMLElement | null): Box | null {
  const tab = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (!tab) return null;
  return {
    left: tab.offsetLeft,
    top: tab.offsetTop,
    width: tab.offsetWidth,
    height: tab.offsetHeight,
  };
}

function isSameBox(a: Box | null, b: Box | null): boolean {
  return (
    a?.left === b?.left && a?.top === b?.top && a?.width === b?.width && a?.height === b?.height
  );
}

/**
 * The highlight of the selected tab. It slides to the new tab when the selection changes; the
 * global reduced-motion rule makes that instant. Render the result first inside the list, which
 * must be `relative`. A hook of the list, because a child cannot read the list's ref on mount.
 */
export function useTabIndicator(listRef: RefObject<HTMLDivElement | null>, variant: TabsVariant) {
  const [box, setBox] = useState<Box | null>(null);

  const measure = useCallback(() => {
    const next = readActiveTab(listRef.current);
    setBox(previous => (isSameBox(previous, next) ? previous : next));
  }, [listRef]);

  // No dependencies: a new selection, label or count all arrive as a render.
  useLayoutEffect(measure);

  // A size change without a render: the window, a web font, a dialog that becomes visible.
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.querySelectorAll('[role="tab"]').forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [listRef, measure]);

  if (!box) return null;

  const isUnderline = variant === 'underline';
  return (
    <span
      aria-hidden="true"
      data-tab-indicator=""
      className={`pointer-events-none absolute transition-all duration-200 ease-out ${
        isUnderline
          ? 'bg-[var(--color-primary)]'
          : 'rounded-lg border border-[var(--color-border)]/60 bg-[var(--color-surface)] shadow-xs'
      }`}
      style={{
        left: box.left,
        width: box.width,
        top: isUnderline ? box.top + box.height - UNDERLINE_HEIGHT : box.top,
        height: isUnderline ? UNDERLINE_HEIGHT : box.height,
      }}
    />
  );
}
