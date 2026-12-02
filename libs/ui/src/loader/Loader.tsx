import { type CSSProperties } from 'react';

import { Loader2 } from 'lucide-react';

import { useUiMessages } from '../messages';

import type { LoaderProps, LoaderSize, LoaderVariant } from './Loader.types';

export type { LoaderProps, LoaderSize, LoaderVariant };

const SIZE_MAP: Record<
  LoaderSize,
  {
    icon: string;
    dot: string;
    gap: string;
    bounceHeight: string;
    text: string;
  }
> = {
  sm: {
    icon: 'h-4 w-4',
    dot: 'h-1.5 w-1.5',
    gap: 'gap-1.5',
    bounceHeight: '-5px',
    text: 'text-xs',
  },
  md: {
    icon: 'h-6 w-6',
    dot: 'h-2 w-2',
    gap: 'gap-2',
    bounceHeight: '-8px',
    text: 'text-xs',
  },
  lg: {
    icon: 'h-8 w-8',
    dot: 'h-2.5 w-2.5',
    gap: 'gap-2.5',
    bounceHeight: '-12px',
    text: 'text-sm',
  },
};

export function Loader({
  ref,
  label,
  decorative = false,
  showLabel = false,
  size = 'md',
  variant = 'spinner',
  className = '',
}: LoaderProps) {
  const sizeConfig = SIZE_MAP[size];
  const messages = useUiMessages();
  const text = label ?? messages.loader.label;

  return (
    <div
      ref={ref}
      {...(decorative ? { 'aria-hidden': true } : { role: 'status', 'aria-live': 'polite' })}
      className={`flex flex-col items-center justify-center gap-2.5 ${className}`.trim()}
    >
      {!decorative && <span className="sr-only">{text}</span>}

      {variant === 'spinner' && (
        <Loader2 aria-hidden="true" className={`animate-spin ${sizeConfig.icon}`} />
      )}

      {variant === 'dots' && (
        <div
          className={`flex items-center ${sizeConfig.gap} pt-2`}
          style={{ '--loader-bounce-height': sizeConfig.bounceHeight } as CSSProperties}
          aria-hidden="true"
        >
          <div
            className={`animate-loader-bounce rounded-full bg-current ${sizeConfig.dot}`}
            style={{ animationDelay: '-0.3s' }}
          />
          <div
            className={`animate-loader-bounce rounded-full bg-current ${sizeConfig.dot}`}
            style={{ animationDelay: '-0.15s' }}
          />
          <div className={`animate-loader-bounce rounded-full bg-current ${sizeConfig.dot}`} />
        </div>
      )}

      {variant === 'pulse' && (
        <div className={`flex items-center ${sizeConfig.gap}`} aria-hidden="true">
          <div
            className={`animate-loader-pulse rounded-full bg-current ${sizeConfig.dot}`}
            style={{ animationDelay: '-0.32s' }}
          />
          <div
            className={`animate-loader-pulse rounded-full bg-current ${sizeConfig.dot}`}
            style={{ animationDelay: '-0.16s' }}
          />
          <div className={`animate-loader-pulse rounded-full bg-current ${sizeConfig.dot}`} />
        </div>
      )}

      {showLabel && !decorative && (
        <span
          aria-hidden="true"
          className={`font-medium font-sans text-[var(--color-text-muted)] ${sizeConfig.text}`}
        >
          {text}
        </span>
      )}
    </div>
  );
}
