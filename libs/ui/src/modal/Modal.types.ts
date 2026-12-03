import type { ReactNode, RefObject } from 'react';

export type ModalSize = 'sm' | 'md' | 'lg';

export interface ModalProps {
  /** Dialog heading. Also the accessible name. */
  title: string;

  /** Short explanation under the title. Becomes the accessible description. */
  description?: ReactNode;

  /** Leading header visual, for example a variant icon. */
  icon?: ReactNode;

  /**
   * Maximum panel width: `sm` 28rem, `md` 32rem, `lg` 48rem.
   * @default 'md'
   */
  size?: ModalSize;

  /**
   * Called on the close button, Escape and a backdrop click. The modal never closes itself:
   * the caller unmounts it.
   */
  onClose: () => void;

  /**
   * Locks the close button, Escape and the backdrop while an operation runs.
   * @default false
   */
  isBusy?: boolean;

  /** Action row pinned under the scrolling body. */
  footer?: ReactNode;

  /** Element focused on open. Defaults to the first form control, then the first action. */
  initialFocusRef?: RefObject<HTMLElement | null>;

  /**
   * Use `alertdialog` for confirmations that need an answer.
   * @default 'dialog'
   */
  role?: 'dialog' | 'alertdialog';

  /** Extra classes for the dialog element. */
  className?: string;

  /** Scrolling body content. */
  children?: ReactNode;
}
