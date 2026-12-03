import type { HTMLAttributes, Ref } from 'react';
import { createPortal } from 'react-dom';

import { useOverlayHost } from '../overlay-host';

export interface PopupSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  /** Plays the entrance motion. Turn it off while the popup is not positioned yet. */
  animate?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/** The shared floating surface: one shadow, radius, motion and z-index. It portals itself into the overlay host. */
export function PopupSurface({ animate = true, className = '', ...props }: PopupSurfaceProps) {
  const host = useOverlayHost();

  return createPortal(
    <div
      {...props}
      className={`fixed z-[var(--z-popup)] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] font-sans text-[var(--color-text-main)] shadow-[var(--shadow-dropdown)] ${animate ? 'animate-popup-enter' : ''} ${className}`.trim()}
    />,
    host,
  );
}
