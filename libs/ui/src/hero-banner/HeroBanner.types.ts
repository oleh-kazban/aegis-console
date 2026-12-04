import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react';

export type HeroBannerContainerTag = 'div' | 'section' | 'article' | 'header';
export type HeroBannerTitleTag = 'h1' | 'h2' | 'h3' | 'h4';

export interface HeroBannerElements {
  div: HTMLDivElement;
  section: HTMLElement;
  article: HTMLElement;
  header: HTMLElement;
}

export interface HeroBannerProps<T extends HeroBannerContainerTag = 'div'> {
  /**
   * Root semantic container element.
   * @default 'div'
   */
  as?: T;

  /**
   * Optional scenic background image URL.
   */
  backgroundImage?: string;

  /**
   * Optional extra scrim layer, drawn over the base scrim. The base scrim always stays.
   */
  scrimClassName?: string;

  /**
   * Optional direct prop for the category eyebrow / badge.
   * Rendered automatically when `children` is omitted.
   */
  eyebrow?: ReactNode;

  /**
   * Optional direct prop for the primary headline.
   * Rendered automatically when `children` is omitted.
   */
  title?: ReactNode;

  /**
   * Semantic heading level for the title when using direct props.
   * @default 'h2'
   */
  titleAs?: HeroBannerTitleTag;

  /**
   * Optional direct prop for the subtitle or atmospheric voice copy.
   * Rendered automatically when `children` is omitted.
   */
  subtitle?: ReactNode;

  /**
   * Optional direct prop for the top-right auxiliary context area (e.g. location tag).
   * Rendered automatically when `children` is omitted.
   */
  aside?: ReactNode;

  /**
   * Optional direct prop for the bottom metadata bar.
   * Rendered automatically when `children` is omitted.
   */
  meta?: ReactNode;

  /**
   * Optional direct prop for the bottom action controls.
   * Rendered automatically when `children` is omitted.
   */
  actions?: ReactNode;

  /**
   * Ref forwarded to the root element.
   */
  ref?: Ref<HeroBannerElements[T]>;

  /**
   * Custom container class.
   */
  className?: string;

  /**
   * Custom classes for the inner z-10 content wrapper.
   */
  contentClassName?: string;

  /** HTML id */
  id?: string;

  /** Inline styles */
  style?: CSSProperties;

  /**
   * Custom child content for pure compound slot composition.
   */
  children?: ReactNode;

  /** Test automation identifier */
  'data-testid'?: string;

  /** Accessible label */
  'aria-label'?: string;

  /** Accessible labelling element ID */
  'aria-labelledby'?: string;
}

export interface HeroBannerTopProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export interface HeroBannerHeaderProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export interface HeroBannerEyebrowProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export interface HeroBannerTitleProps extends HTMLAttributes<HTMLHeadingElement> {
  as?: HeroBannerTitleTag;
  ref?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}

export interface HeroBannerDescriptionProps extends HTMLAttributes<HTMLParagraphElement> {
  ref?: Ref<HTMLParagraphElement>;
  children?: ReactNode;
}

export interface HeroBannerAsideProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export interface HeroBannerBottomProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export interface HeroBannerMetaProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export interface HeroBannerActionsProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}
