import type { ReactNode, Ref } from 'react';

export type CardHeadingLevel = 'h2' | 'h3' | 'h4' | 'h5';

export type CardContainerTag = 'div' | 'section' | 'article';

export interface CardProps<T extends CardContainerTag = 'div'> {
  /**
   * React 19 ref forwarded directly to the root element.
   */
  ref?: Ref<HTMLElementTagNameMap[T]>;

  /**
   * Optional semantic container tag.
   * @default 'div'
   */
  as?: T;

  /**
   * Card title string or custom node.
   */
  title?: ReactNode;

  /**
   * Optional card subtitle string or node.
   */
  subtitle?: ReactNode;

  /**
   * Semantic heading level for the title element.
   * @default 'h3'
   */
  titleAs?: CardHeadingLevel;

  /**
   * Header action bar slot.
   */
  actions?: ReactNode;

  /**
   * Projected card body content.
   */
  children?: ReactNode;

  /**
   * Bottom bordered footer slot.
   */
  footer?: ReactNode;

  /**
   * Standard container ID.
   */
  id?: string;

  /**
   * Root container class overrides.
   */
  className?: string;
}
