import { type KeyboardEvent } from 'react';

import { type SelectOption } from './Select.types';

export function findNextEnabled<T extends string | number>(
  options: SelectOption<T>[],
  startIndex: number,
  step: 1 | -1,
): number {
  if (options.length === 0) return -1;
  let count = 0;
  let curr = startIndex;
  while (count < options.length) {
    curr = (curr + step + options.length) % options.length;
    if (!options[curr].disabled) {
      return curr;
    }
    count++;
  }
  return -1;
}

export function findFirstEnabled<T extends string | number>(options: SelectOption<T>[]): number {
  for (let i = 0; i < options.length; i++) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

export function findLastEnabled<T extends string | number>(options: SelectOption<T>[]): number {
  for (let i = options.length - 1; i >= 0; i--) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

export function getNavigatedIndex<T extends string | number>(
  key: string,
  options: SelectOption<T>[],
  currentIndex: number,
): number | null {
  switch (key) {
    case 'ArrowDown':
      return findNextEnabled(options, currentIndex, 1);
    case 'ArrowUp':
      return findNextEnabled(options, currentIndex, -1);
    case 'Home':
      return findFirstEnabled(options);
    case 'End':
      return findLastEnabled(options);
    default:
      return null;
  }
}

export interface SelectKeyDownParams<T extends string | number> {
  event: KeyboardEvent<HTMLButtonElement>;
  disabled: boolean;
  isOpen: boolean;
  options: SelectOption<T>[];
  highlightedIndex: number;
  setHighlightedIndex: (value: number | ((prev: number) => number)) => void;
  selectOption: (option: SelectOption<T>) => void;
  open: () => void;
  close: () => void;
  focusButton: () => void;
}

export function handleSelectKeyDown<T extends string | number>({
  event,
  disabled,
  isOpen,
  options,
  highlightedIndex,
  setHighlightedIndex,
  selectOption,
  open,
  close,
  focusButton,
}: SelectKeyDownParams<T>) {
  if (disabled) return;

  if (!isOpen) {
    const isNavigationKey =
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Enter' ||
      event.key === ' ';

    if (isNavigationKey) {
      event.preventDefault();
      open();
    }
    return;
  }

  const navIndex = getNavigatedIndex(event.key, options, highlightedIndex);
  if (navIndex !== null) {
    event.preventDefault();
    setHighlightedIndex(navIndex);
    return;
  }

  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    const option = options[highlightedIndex];
    if (option && !option.disabled) {
      selectOption(option);
    }
    return;
  }

  if (event.key === 'Escape') {
    event.preventDefault();
    close();
    focusButton();
    return;
  }

  if (event.key === 'Tab') {
    close();
  }
}
