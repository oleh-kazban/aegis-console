import type { ReactNode, Ref } from 'react';

import type { Alignment } from '../hooks';

export interface FloatingMenuOption<T> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  className?: string;
  indicatorClassName?: string;
}

export interface FloatingMenuProps<T extends string> {
  options: FloatingMenuOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  placeholder?: string;
  alignment?: Alignment;
  disabled?: boolean;
  /** Trigger button styling escape hatch */
  className?: string;
  containerClassName?: string;
  ref?: Ref<HTMLButtonElement>;
}

export interface DotsFloatingMenuOption {
  /** Stable key; two options may share a label. */
  id: string;
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
  className?: string;
}

export interface DotsFloatingMenuProps {
  options: DotsFloatingMenuOption[];
  ariaLabel: string;
  alignment?: Alignment;
  disabled?: boolean;
  icon?: ReactNode;
  /** Trigger button styling escape hatch */
  className?: string;
  containerClassName?: string;
  ref?: Ref<HTMLButtonElement>;
}
