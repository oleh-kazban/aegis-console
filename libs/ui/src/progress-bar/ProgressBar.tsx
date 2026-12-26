import { useId } from 'react';

import {
  type ProgressBarProps,
  type ProgressBarSize,
  type ProgressBarVariant,
} from './ProgressBar.types';

const SIZE_CLASSES: Record<ProgressBarSize, string> = {
  sm: 'h-1',
  md: 'h-2',
  lg: 'h-3',
};

const VARIANT_CLASSES: Record<ProgressBarVariant, string> = {
  primary: 'bg-[var(--color-primary)]',
  success: 'bg-[var(--color-status-success)]',
  warning: 'bg-[var(--color-status-warning)]',
  danger: 'bg-[var(--color-status-danger)]',
  info: 'bg-[var(--color-status-info)]',
};

/** Moving highlight clipped to the fill; spans the whole track while the value is 0. */
function ProgressShimmer({ percentage }: { percentage: number }) {
  return (
    <div
      aria-hidden="true"
      style={{ width: percentage > 0 ? `${percentage}%` : '100%' }}
      className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden rounded-full"
    >
      <div className="absolute inset-y-0 w-1/2 animate-progress-shimmer motion-reduce:animate-none bg-gradient-to-r from-transparent via-[var(--color-text-inverse)]/30 to-transparent" />
    </div>
  );
}

function normalizeProgress(
  { value, min, max }: { value: number; min: number; max: number },
  indeterminate: boolean,
) {
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : Math.max(safeMin + 1, 100);
  const safeVal = Number.isFinite(value) ? Math.min(safeMax, Math.max(safeMin, value)) : safeMin;
  const percentage = indeterminate
    ? 0
    : Math.round(((safeVal - safeMin) / (safeMax - safeMin)) * 100);
  return { safeMin, safeMax, safeVal, percentage };
}

function ProgressFill({
  indeterminate,
  shimmer,
  percentage,
  className,
}: {
  indeterminate: boolean;
  shimmer: boolean;
  percentage: number;
  className: string;
}) {
  if (indeterminate) {
    return (
      <div
        className={`h-full w-2/5 rounded-full animate-progress-indeterminate motion-reduce:animate-none ${className}`}
      />
    );
  }
  return (
    <>
      <div
        style={{ width: `${percentage}%` }}
        // eslint-disable-next-line aegis/no-arbitrary-value -- transition property list, no token form
        className={`h-full rounded-full transition-[width,background-color] duration-300 ease-out ${className}`}
      />
      {shimmer && <ProgressShimmer percentage={percentage} />}
    </>
  );
}

export function ProgressBar({
  ref,
  value = 0,
  max = 100,
  min = 0,
  indeterminate = false,
  active = false,
  variant = 'primary',
  size = 'md',
  label,
  showValue = false,
  valueLabel,
  ariaValueText,
  helperText,
  'aria-label': ariaLabel,
  className = '',
  trackClassName = '',
  barClassName = '',
  containerClassName = '',
  ...props
}: ProgressBarProps) {
  const generatedId = useId();
  const labelId = `${generatedId}-label`;

  const { safeMin, safeMax, safeVal, percentage } = normalizeProgress(
    { value, min, max },
    indeterminate,
  );

  const displayedValue = valueLabel ?? (showValue && !indeterminate ? `${percentage}%` : null);

  const trackHeightClass = SIZE_CLASSES[size] ?? SIZE_CLASSES.md;
  const barColorClass = VARIANT_CLASSES[variant] ?? VARIANT_CLASSES.primary;

  const valueText =
    ariaValueText ?? (typeof displayedValue === 'string' ? displayedValue : `${percentage}%`);
  const showShimmer = active && !indeterminate;

  return (
    <div
      ref={ref}
      className={`space-y-1.5 w-full text-left font-sans ${containerClassName} ${className}`.trim()}
    >
      {(label || displayedValue) && (
        <div className="flex items-center justify-between text-xs">
          {label && (
            <span
              id={labelId}
              className="font-medium text-[var(--color-text-main)] truncate select-none"
            >
              {label}
            </span>
          )}
          {displayedValue && (
            <span className="font-mono text-caption text-[var(--color-text-secondary)] shrink-0 ml-2 select-none">
              {displayedValue}
            </span>
          )}
        </div>
      )}

      <div
        {...props}
        role="progressbar"
        aria-labelledby={label ? labelId : undefined}
        aria-label={ariaLabel}
        aria-valuenow={indeterminate ? undefined : safeVal}
        aria-valuemin={indeterminate ? undefined : safeMin}
        aria-valuemax={indeterminate ? undefined : safeMax}
        aria-valuetext={indeterminate ? undefined : valueText}
        aria-busy={showShimmer ? true : undefined}
        className={`relative w-full overflow-hidden rounded-full bg-[var(--color-surface-subtle)] border border-[var(--color-border)]/50 ${trackHeightClass} ${trackClassName}`.trim()}
      >
        <ProgressFill
          indeterminate={indeterminate}
          shimmer={showShimmer}
          percentage={percentage}
          className={`${barColorClass} ${barClassName}`}
        />
      </div>

      {helperText && (
        <p className="text-caption text-[var(--color-text-muted)] leading-tight select-none">
          {helperText}
        </p>
      )}
    </div>
  );
}
