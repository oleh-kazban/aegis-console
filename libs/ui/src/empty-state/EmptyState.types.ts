import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react';

export type EmptyStateVariant = 'default' | 'dashed' | 'compact';
export type EmptyStateTitleTag = 'h2' | 'h3' | 'h4' | 'h5';

export interface EmptyStateProps {
  /**
   * Decorative icon or visual badge.
   */
  icon?: ReactNode;

  /**
   * Primary title or headline (e.g. "No survivors online", "No matching search results").
   */
  title?: ReactNode;

  /**
   * Semantic heading level for the title element.
   * @default 'h3'
   */
  titleAs?: EmptyStateTitleTag;

  /**
   * Detailed explanatory copy explaining why the section is empty or how to resolve it.
   */
  description?: ReactNode;

  /**
   * Action button slot (e.g. <Button>Clear filters</Button> or <Button>Install Mod</Button>).
   */
  action?: ReactNode;

  /**
   * Visual framing variant:
   * - `default`: Unbordered, transparent surface. Ideal within existing cards or table rows.
   * - `dashed`: Contained surface with subtle dashed border. Ideal for dropzones or standalone sections.
   * - `compact`: Reduced padding for small widgets or narrow sidebars.
   * @default 'default'
   */
  variant?: EmptyStateVariant;

  /**
   * Reduced padding and title size for small widgets, table rows and menus. Works with every variant.
   * @default false
   */
  compact?: boolean;

  /**
   * Forwarded React 19 ref for the root container.
   */
  ref?: Ref<HTMLDivElement>;

  /** Custom container class */
  className?: string;

  /** HTML id */
  id?: string;

  /** Inline styles */
  style?: CSSProperties;

  /**
   * Custom child elements for slot-based compound composition.
   */
  children?: ReactNode;

  /** Test automation identifier */
  'data-testid'?: string;

  /** Accessible label */
  'aria-label'?: string;

  /** Accessible labelling element ID */
  'aria-labelledby'?: string;
}

export interface EmptyStateIconProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export interface EmptyStateTitleProps extends HTMLAttributes<HTMLHeadingElement> {
  as?: EmptyStateTitleTag;
  ref?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}

export interface EmptyStateDescriptionProps extends HTMLAttributes<HTMLParagraphElement> {
  ref?: Ref<HTMLParagraphElement>;
  children?: ReactNode;
}

export interface EmptyStateActionsProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}
