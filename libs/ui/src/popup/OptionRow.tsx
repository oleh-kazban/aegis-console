import type { ComponentType, HTMLAttributes, ReactNode, Ref } from 'react';

export interface OptionRowProps extends Omit<HTMLAttributes<HTMLElement>, 'onSelect'> {
  /** Element to render. Use `button` when the row must be focusable or inside a form. */
  as?: 'div' | 'li' | 'button';
  selected?: boolean;
  /** Overrides `aria-selected` when it should differ from `selected` (the active option of a combobox). */
  ariaSelected?: boolean;
  /** The keyboard or pointer cursor is on this row. */
  highlighted?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  ref?: Ref<HTMLElement>;
}

type RowElementProps = HTMLAttributes<HTMLElement> & {
  ref?: Ref<HTMLElement>;
  type?: 'button';
  disabled?: boolean;
};

function getStateClasses(selected: boolean, highlighted: boolean, disabled: boolean): string {
  if (disabled) {
    return 'opacity-40 cursor-not-allowed pointer-events-none text-[var(--color-text-muted)]';
  }
  if (selected) {
    return 'bg-[var(--color-primary)]/10 text-[var(--color-primary)] font-semibold';
  }
  if (highlighted) {
    return 'bg-[var(--color-surface-subtle)] text-[var(--color-text-main)]';
  }
  return 'text-[var(--color-text-main)] hover:bg-[var(--color-surface-subtle)]';
}

/** The shared option row of every list popup: one highlight, selected and disabled style. */
export function OptionRow({
  as = 'div',
  selected = false,
  ariaSelected,
  highlighted = false,
  disabled = false,
  onSelect,
  leading,
  trailing,
  className = '',
  children,
  onClick,
  ...props
}: OptionRowProps) {
  // `as` is one of three intrinsic tags that share these props.
  const Component = as as unknown as ComponentType<RowElementProps>;

  return (
    <Component
      {...(as === 'button' ? { type: 'button', disabled } : {})}
      {...props}
      role="option"
      aria-selected={ariaSelected ?? selected}
      aria-disabled={disabled || undefined}
      data-highlighted={highlighted || undefined}
      onClick={event => {
        onClick?.(event);
        if (!disabled) onSelect?.();
      }}
      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left font-sans text-xs transition-colors cursor-pointer ${getStateClasses(selected, highlighted, disabled)} ${className}`.trim()}
    >
      {leading}
      {children}
      {trailing}
    </Component>
  );
}
