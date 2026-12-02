import type { Ref } from 'react';

export type LoaderSize = 'sm' | 'md' | 'lg';
export type LoaderVariant = 'spinner' | 'dots' | 'pulse';

export interface LoaderProps {
  /**
   * Accessible description announced by screen readers.
   * Falls back to the `loader.label` message.
   */
  label?: string;

  /**
   * Renders visual text label below the indicator.
   * @default false
   */
  showLabel?: boolean;

  /**
   * Dimensional scale.
   * @default 'md'
   */
  size?: LoaderSize;

  /**
   * Visual indicator style.
   * @default 'spinner'
   */
  variant?: LoaderVariant;

  /**
   * Hides the indicator from assistive technology: no role, no label.
   * Use it when the parent already announces the busy state.
   * @default false
   */
  decorative?: boolean;

  /**
   * Root container styling escape hatch.
   */
  className?: string;

  /**
   * React 19 native ref forwarded directly to the root element.
   */
  ref?: Ref<HTMLDivElement>;
}
