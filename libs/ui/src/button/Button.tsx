import type { MouseEvent } from 'react';

import { Loader } from '../loader/Loader';

import type { ButtonIcon, ButtonProps, ButtonVariant } from './Button.types';

export type { ButtonIcon, ButtonProps, ButtonVariant };

/* --------------------------------------------------------------------------
   STYLE CONFIGURATIONS (100% CSS Variable Tokens — Canonical 36px / h-9)
   -------------------------------------------------------------------------- */

const VARIANT_CLASSES: Record<ButtonVariant, { standard: string; destructive: string }> = {
  primary: {
    standard:
      'bg-[var(--color-primary)] text-[var(--color-primary-fg)] enabled:not-aria-disabled:hover:bg-[var(--color-primary-hover)] enabled:not-aria-disabled:active:opacity-95 shadow-xs border border-transparent focus-visible:focus-ring',
    destructive:
      'bg-[var(--color-status-danger)] text-[var(--color-status-danger-fg)] enabled:not-aria-disabled:hover:opacity-90 enabled:not-aria-disabled:active:opacity-95 shadow-xs border border-transparent focus-visible:focus-ring',
  },
  secondary: {
    standard:
      'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] enabled:not-aria-disabled:hover:bg-[var(--color-surface-hover)] enabled:not-aria-disabled:hover:text-[var(--color-text-main)] enabled:not-aria-disabled:active:bg-[var(--color-surface-subtle)] shadow-xs focus-visible:focus-ring',
    destructive:
      'border border-[var(--color-status-danger-border)] bg-[var(--color-surface)] text-[var(--color-status-danger)] enabled:not-aria-disabled:hover:bg-[var(--color-status-danger-light)] enabled:not-aria-disabled:active:opacity-90 shadow-xs focus-visible:focus-ring',
  },
  ghost: {
    standard:
      'border border-transparent bg-transparent text-[var(--color-text-secondary)] enabled:not-aria-disabled:hover:bg-[var(--color-surface-hover)] enabled:not-aria-disabled:hover:text-[var(--color-text-main)] enabled:not-aria-disabled:active:bg-[var(--color-surface-subtle)] focus-visible:focus-ring',
    destructive:
      'border border-transparent bg-transparent text-[var(--color-status-danger)] enabled:not-aria-disabled:hover:bg-[var(--color-status-danger-light)] enabled:not-aria-disabled:active:opacity-90 focus-visible:focus-ring',
  },
  text: {
    standard:
      'border-0 bg-transparent text-[var(--color-primary)] enabled:not-aria-disabled:hover:underline enabled:not-aria-disabled:active:opacity-80 p-0 h-auto font-medium after:absolute after:-inset-1 shadow-none focus-visible:focus-ring',
    destructive:
      'border-0 bg-transparent text-[var(--color-status-danger)] enabled:not-aria-disabled:hover:underline enabled:not-aria-disabled:active:opacity-80 p-0 h-auto font-medium after:absolute after:-inset-1 shadow-none focus-visible:focus-ring',
  },
};

const BUTTON_DIMENSION_CLASS = 'h-9 px-3.5 py-1.5 text-xs gap-2 rounded-lg font-medium';
const ICON_ONLY_DIMENSION_CLASS = 'h-9 w-9 p-0 rounded-lg justify-center shrink-0';
const TEXT_DIMENSION_CLASS = 'text-xs gap-1.5';
const ICON_CLASS = 'w-4 h-4 shrink-0';

function ignoreClick(event: MouseEvent) {
  // Also stops a submit button from submitting, by click or by Enter in a field.
  event.preventDefault();
  event.stopPropagation();
}

function renderIcon(Icon: ButtonIcon | undefined) {
  return Icon ? <Icon className={ICON_CLASS} aria-hidden={true} /> : null;
}

/* --------------------------------------------------------------------------
   BUTTON COMPONENT
   -------------------------------------------------------------------------- */

export function Button({
  ref,
  type = 'button',
  variant = 'secondary',
  destructive = false,
  icon,
  leftIcon,
  rightIcon,
  isLoading = false,
  fullWidth = false,
  disabled = false,
  className = '',
  children,
  onClick,
  'aria-disabled': ariaDisabled,
  ...props
}: ButtonProps) {
  const isText = variant === 'text';
  const iconOnly = icon !== undefined;

  let dimensionClass = BUTTON_DIMENSION_CLASS;
  if (isText) {
    dimensionClass = TEXT_DIMENSION_CLASS;
  } else if (iconOnly) {
    dimensionClass = ICON_ONLY_DIMENSION_CLASS;
  }

  let alignmentClass = '';
  if (fullWidth) {
    alignmentClass = 'w-full justify-center';
  } else if (iconOnly) {
    alignmentClass = 'justify-center';
  }

  const variantStyle = VARIANT_CLASSES[variant][destructive ? 'destructive' : 'standard'];
  // A caller that positions the button itself (absolute, fixed, sticky) keeps its position;
  // `relative` is only the default anchor for the spinner overlay and the text hit area.
  const positionClass = /(^|\s)(absolute|fixed|sticky)(\s|$)/.test(className) ? '' : 'relative';
  const hasChildren = children !== undefined && children !== null && children !== false;

  return (
    <button
      {...props}
      ref={ref}
      type={type}
      // Native `disabled` drops keyboard focus, so a loading button only says it is disabled.
      disabled={disabled && !isLoading}
      aria-disabled={isLoading || ariaDisabled}
      onClick={isLoading ? ignoreClick : onClick}
      aria-busy={isLoading || undefined}
      className={`${positionClass} inline-flex items-center whitespace-nowrap select-none transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:shadow-none focus-visible:focus-ring ${alignmentClass} ${variantStyle} ${dimensionClass} ${className}`.trim()}
    >
      <span
        className={`inline-flex items-center justify-center ${isText ? 'gap-1.5' : 'gap-2'} ${isLoading ? 'opacity-0' : ''}`.trim()}
      >
        {renderIcon(icon ?? leftIcon)}
        {hasChildren && <span className="inline-flex items-center gap-1.5">{children}</span>}
        {renderIcon(rightIcon)}
      </span>
      {isLoading && <Loader decorative size="sm" className="absolute inset-0 m-auto" />}
    </button>
  );
}
