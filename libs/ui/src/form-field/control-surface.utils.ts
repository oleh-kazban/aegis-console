export interface ControlSurfaceOptions {
  error?: boolean;
  disabled?: boolean;
  /** Ring and border follow focus inside the surface (wrappers around an inner input). */
  focusWithin?: boolean;
}

const BASE = 'rounded-lg border bg-[var(--color-surface)] shadow-xs transition-colors';

const BORDER = {
  default: {
    within:
      'border-[var(--color-border)] focus-within:border-[var(--color-primary)] focus-within:focus-ring',
    visible:
      'border-[var(--color-border)] focus-visible:border-[var(--color-primary)] focus-visible:focus-ring',
  },
  error: {
    within:
      'border-[var(--color-status-danger)] focus-within:border-[var(--color-status-danger)] focus-within:focus-ring',
    visible:
      'border-[var(--color-status-danger)] focus-visible:border-[var(--color-status-danger)] focus-visible:focus-ring',
  },
};

const DISABLED = 'opacity-50 cursor-not-allowed bg-[var(--color-surface-subtle)]';

export function controlSurfaceClasses({
  error = false,
  disabled = false,
  focusWithin = false,
}: ControlSurfaceOptions): string {
  const border = BORDER[error ? 'error' : 'default'][focusWithin ? 'within' : 'visible'];
  return [BASE, border, disabled && DISABLED].filter(Boolean).join(' ');
}
