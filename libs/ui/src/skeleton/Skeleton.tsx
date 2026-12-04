import type { CSSProperties } from 'react';

import { useUiMessages } from '../messages';

import type { SkeletonProps } from './Skeleton.types';
import {
  formatDimension,
  getSkeletonAnimationClass,
  getSkeletonVariantClass,
} from './skeleton.utils';

export function Skeleton({
  ref,
  variant = 'text',
  animation = 'pulse',
  width,
  height,
  lines = 1,
  lastLineWidth = '75%',
  decorative = false,
  className = '',
  style,
  role: propRole,
  'aria-hidden': propAriaHidden,
  'aria-label': propAriaLabel,
  ...props
}: SkeletonProps) {
  const messages = useUiMessages();
  const isAriaHidden = decorative || propAriaHidden === true || propAriaHidden === 'true';
  const role = isAriaHidden ? undefined : (propRole ?? 'status');
  const ariaLabel = isAriaHidden ? undefined : (propAriaLabel ?? messages.loader.label);

  const isMultiLine = variant === 'text' && lines > 1;
  const variantClass = getSkeletonVariantClass(variant);
  const animationClass = getSkeletonAnimationClass(animation);
  const baseClasses = `bg-[var(--color-surface-subtle)] ${variantClass} ${animationClass}`.trim();

  const formattedWidth = formatDimension(width);
  const formattedHeight = formatDimension(height);

  const inlineStyles: CSSProperties = {
    ...style,
    ...(formattedWidth ? { width: formattedWidth } : {}),
    ...(formattedHeight ? { height: formattedHeight } : {}),
  };

  if (isMultiLine) {
    const containerStyle: CSSProperties = {
      ...style,
      ...(formattedWidth ? { width: formattedWidth } : {}),
    };

    return (
      <div
        ref={ref}
        role={role}
        aria-label={ariaLabel}
        aria-hidden={isAriaHidden ? true : undefined}
        className={`flex flex-col gap-2 ${className}`.trim()}
        style={containerStyle}
        {...props}
      >
        {Array.from({ length: lines }).map((_, index) => {
          const isLast = index === lines - 1;
          const lineStyle: CSSProperties = {
            height: formattedHeight ?? '1em',
            width: isLast ? lastLineWidth : '100%',
          };

          return <div key={index} className={`${baseClasses} h-4 w-full`} style={lineStyle} />;
        })}
      </div>
    );
  }

  const defaultHeightClass = variant === 'text' && !formattedHeight ? 'h-4' : '';
  const defaultWidthClass = variant === 'text' && !formattedWidth ? 'w-full' : '';

  return (
    <div
      ref={ref}
      role={role}
      aria-label={ariaLabel}
      aria-hidden={isAriaHidden ? true : undefined}
      style={inlineStyles}
      className={`${baseClasses} ${defaultHeightClass} ${defaultWidthClass} ${className}`.trim()}
      {...props}
    />
  );
}
