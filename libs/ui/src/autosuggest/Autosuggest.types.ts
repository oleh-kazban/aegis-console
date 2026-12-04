import type { ReactNode, Ref } from 'react';

export interface AutosuggestProps<T> {
  /** React 19 ref forwarded directly to the underlying <input> */
  ref?: Ref<HTMLInputElement>;

  /** Form field identity */
  id?: string;
  name?: string;
  label?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;

  /** Controlled value & change handler */
  value: string;
  onChange: (_value: string) => void;

  /** Suggestions dataset */
  items: T[];

  /** Selection callback */
  onSelect: (_item: T) => void;

  /** Resolution accessors */
  getOptionLabel: (_item: T) => string;
  getOptionKey: (_item: T) => string | number;
  renderOption?: (_item: T, _isHighlighted: boolean) => ReactNode;

  /** Operational states */
  isLoading?: boolean;

  /** Configuration & strings */
  placeholder?: string;
  minChars?: number;
  emptyText?: string;
  /** Status text while `isLoading` (default: 'Searching...') */
  loadingText?: string;
  /** Accessible label of the clear button (default: 'Clear search') */
  clearLabel?: string;

  /** Accessibility */
  'aria-label'?: string;

  /** Styling class applied directly to the underlying <input> element */
  className?: string;

  /** Standard container styling escape hatch */
  containerClassName?: string;
}
