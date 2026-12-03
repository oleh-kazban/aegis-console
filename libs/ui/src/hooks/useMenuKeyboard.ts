import { type KeyboardEvent, useCallback, useEffect, useRef } from 'react';

export interface UseMenuKeyboardOptions {
  isEnabled: boolean[] | ((index: number) => boolean);
  count: number;
  isOpen: boolean;
  isPositioned: boolean;
  /** Option focused on open when it is enabled; the first enabled option otherwise. */
  initialIndex?: number;
}

/**
 * Focus and arrow-key navigation for a menu: focuses an option once the menu is open and
 * positioned, moves with ArrowDown/ArrowUp (wrapping), Home and End, and skips disabled options.
 */
export function useMenuKeyboard(options: UseMenuKeyboardOptions) {
  const optionRefs = useRef<(HTMLElement | null)[]>([]);
  const latest = useRef(options);

  useEffect(() => {
    latest.current = options;
  });

  const { isOpen, isPositioned } = options;

  useEffect(() => {
    if (!isOpen || !isPositioned) return;
    const { isEnabled, count, initialIndex } = latest.current;
    const enabled = (index: number) =>
      typeof isEnabled === 'function' ? isEnabled(index) : (isEnabled[index] ?? false);
    const first = Array.from({ length: count }, (_, index) => index).find(enabled);
    const target = initialIndex !== undefined && enabled(initialIndex) ? initialIndex : first;
    if (target !== undefined) optionRefs.current[target]?.focus();
  }, [isOpen, isPositioned]);

  const optionRef = useCallback(
    (index: number) => (element: HTMLElement | null) => {
      optionRefs.current[index] = element;
    },
    [],
  );

  const onOptionKeyDown = useCallback((event: KeyboardEvent<HTMLElement>, index: number) => {
    const { isEnabled, count } = latest.current;
    const enabled = (i: number) =>
      typeof isEnabled === 'function' ? isEnabled(i) : (isEnabled[i] ?? false);
    const indexes = Array.from({ length: count }, (_, i) => i);
    const step = (direction: 1 | -1) =>
      indexes
        .map((_, offset) => (index + direction * (offset + 1) + count * count) % count)
        .find(enabled);

    let next: number | undefined;
    if (event.key === 'ArrowDown') next = step(1);
    else if (event.key === 'ArrowUp') next = step(-1);
    else if (event.key === 'Home') next = indexes.find(enabled);
    else if (event.key === 'End') next = [...indexes].reverse().find(enabled);

    if (next !== undefined) {
      event.preventDefault();
      optionRefs.current[next]?.focus();
    }
  }, []);

  return { optionRef, onOptionKeyDown };
}
