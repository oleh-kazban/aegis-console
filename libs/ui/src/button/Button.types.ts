import { type ButtonHTMLAttributes, type ComponentType, type ReactNode, type Ref } from 'react';

import { type LucideIcon } from 'lucide-react';

/**
 * - `primary`: the main action of a view.
 * - `secondary`: a standard action.
 * - `ghost`: a padded, low-emphasis action for toolbars and dialog footers, and the icon-only form.
 * - `text`: an inline action that does not change line height. Its 24 px hit area is a pseudo-element
 *   (`after:-inset-1`), so it adds no height. It is not navigation: use a link.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'text';

export type ButtonIcon =
  LucideIcon | ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

interface ButtonBaseProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /**
   * React 19 ref forwarded directly to the native <button> element.
   */
  ref?: Ref<HTMLButtonElement>;

  /**
   * Visual style variant of the button. See {@link ButtonVariant} for the role of each.
   * @default 'secondary'
   */
  variant?: ButtonVariant;

  /**
   * Applies destructive/danger styling across all variants.
   * @default false
   */
  destructive?: boolean;

  /**
   * Displays a loading spinner and ignores clicks. The button is `aria-disabled`, not `disabled`,
   * so it keeps keyboard focus.
   */
  isLoading?: boolean;

  /** Expands the button to 100% of the parent container's width */
  fullWidth?: boolean;
}

/** Icon-only form: a square button named by a required `aria-label`. */
export interface IconButtonProps extends ButtonBaseProps {
  icon: ButtonIcon;
  'aria-label': string;
  children?: never;
  leftIcon?: never;
  rightIcon?: never;
}

/** Labelled form: text content with optional leading and trailing icons. */
export interface LabelledButtonProps extends ButtonBaseProps {
  children: ReactNode;
  leftIcon?: ButtonIcon;
  rightIcon?: ButtonIcon;
  icon?: never;
}

export type ButtonProps = IconButtonProps | LabelledButtonProps;
