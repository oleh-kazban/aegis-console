import {
  type MouseEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';

import { X } from 'lucide-react';

import { Button } from '../button';
import { useUiMessages } from '../messages';
import { registerModalHost } from '../overlay-host';

import type { ModalProps, ModalSize } from './Modal.types';

export type { ModalProps, ModalSize };

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-3xl',
};

const FORM_CONTROL_SELECTOR =
  'input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled)';
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"]):not(:disabled)';

export function Modal({
  title,
  description,
  icon,
  size = 'md',
  onClose,
  isBusy = false,
  footer,
  initialFocusRef,
  role = 'dialog',
  className = '',
  children,
}: ModalProps) {
  const messages = useUiMessages();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Set only when this modal opens the dialog, so StrictMode's second effect run keeps it.
  const openerRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  // Layout phase, so popups rendered in the same commit already see this dialog as the host.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return dialog ? registerModalHost(dialog) : undefined;
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    }
    // Browsers focus the close button first; move focus to the useful control.
    const attached = initialFocusRef?.current;
    const target =
      (attached && dialog.contains(attached) ? attached : null) ??
      dialog.querySelector<HTMLElement>(FORM_CONTROL_SELECTOR) ??
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).find(
        el => el !== closeRef.current,
      ) ??
      dialog;
    target.focus();

    return () => {
      const opener = openerRef.current;
      if (opener && document.contains(opener)) {
        opener.focus();
      }
    };
  }, [initialFocusRef]);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    // React bubbles the non-bubbling cancel through the React tree; the top modal owns it.
    event.stopPropagation();
    if (!isBusy) onClose();
  };

  // A native close (the Escape close watcher) bypasses `cancel`: reopen while busy, else report it.
  const handleNativeClose = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.stopPropagation();
    if (isBusy) {
      event.currentTarget.showModal();
    } else {
      onClose();
    }
  };

  const handleClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (!isBusy && event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      role={role}
      tabIndex={-1}
      data-size={size}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancel}
      onClose={handleNativeClose}
      onClick={handleClick}
      // eslint-disable-next-line aegis/no-arbitrary-value -- viewport-bound height, no token form
      className={`m-auto max-h-[calc(100dvh-2rem)] w-full flex-col rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-0 text-[var(--color-text-main)] shadow-[var(--shadow-card)] backdrop:bg-scrim backdrop:backdrop-blur-xs open:flex ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      <div className="flex shrink-0 items-start justify-between gap-4 p-6 pb-0">
        <div className="flex min-w-0 items-start gap-3.5 [&>svg]:shrink-0">
          {icon}
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-semibold leading-tight text-[var(--color-text-main)] wrap-anywhere"
            >
              {title}
            </h2>
            {description && (
              <div
                id={descriptionId}
                className="mt-2 text-xs leading-relaxed text-[var(--color-text-muted)]"
              >
                {description}
              </div>
            )}
          </div>
        </div>
        <Button
          ref={closeRef}
          variant="ghost"
          icon={X}
          aria-label={messages.modal.close}
          disabled={isBusy}
          onClick={onClose}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
      {footer && <div className="flex shrink-0 justify-end gap-2.5 px-6 pb-6">{footer}</div>}
    </dialog>
  );
}
