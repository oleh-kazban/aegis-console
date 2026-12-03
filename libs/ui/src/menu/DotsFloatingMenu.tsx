import { useEffect } from 'react';

import { MoreVertical } from 'lucide-react';

import { Button } from '../button/Button';
import { useMenuKeyboard, useMergedRef, usePopup } from '../hooks';
import { PopupSurface } from '../popup/PopupSurface';

import type { DotsFloatingMenuOption, DotsFloatingMenuProps } from './FloatingMenu.types';

export type { DotsFloatingMenuOption, DotsFloatingMenuProps };

function getOptionClassName(option: DotsFloatingMenuOption): string {
  if (option.className) {
    return option.className;
  }
  if (option.destructive) {
    return 'text-[var(--color-status-danger)] hover:bg-[var(--color-status-danger-light)] hover:text-[var(--color-status-danger)]';
  }
  return 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-main)]';
}

export function DotsFloatingMenu({
  ref,
  options,
  ariaLabel,
  alignment = 'end',
  disabled = false,
  className = '',
  containerClassName = '',
  icon,
}: DotsFloatingMenuProps) {
  const {
    isOpen,
    close,
    toggle,
    popupPosition,
    containerRef,
    triggerRef,
    triggerProps,
    popupProps,
  } = usePopup(alignment, { role: 'menu' });
  const isPositioned = popupPosition !== null;

  const handleTriggerRef = useMergedRef(triggerRef, ref);

  useEffect(() => {
    if (disabled && isOpen) {
      close();
    }
  }, [disabled, isOpen, close]);

  const { optionRef, onOptionKeyDown } = useMenuKeyboard({
    isEnabled: options.map(option => !option.disabled),
    count: options.length,
    isOpen,
    isPositioned,
  });

  const selectOption = (option: DotsFloatingMenuOption) => {
    if (option.disabled || disabled) return;
    close();
    triggerRef.current?.focus();
    option.onSelect();
  };

  const triggerButtonProps = {
    ...triggerProps,
    ref: handleTriggerRef,
    'aria-label': ariaLabel,
    disabled,
    onClick: toggle,
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${containerClassName}`.trim()}>
      {icon ? (
        <Button {...triggerButtonProps} className={`w-9 justify-center px-0! ${className}`.trim()}>
          {icon}
        </Button>
      ) : (
        <Button {...triggerButtonProps} icon={MoreVertical} className={className} />
      )}

      {isOpen && (
        <PopupSurface
          {...popupProps}
          aria-label={ariaLabel}
          className="min-w-40 p-1 text-xs"
          style={{
            top: popupPosition?.top ?? 0,
            left: popupPosition?.left ?? 0,
            ...(popupPosition ? { maxHeight: popupPosition.maxHeight } : {}),
            visibility: popupPosition ? 'visible' : 'hidden',
          }}
          data-placement={popupPosition?.placement}
        >
          {options.map((option, index) => {
            const optionClass = getOptionClassName(option);

            return (
              <button
                key={option.id}
                ref={optionRef(index)}
                type="button"
                role="menuitem"
                disabled={option.disabled}
                onClick={() => selectOption(option)}
                onKeyDown={event => onOptionKeyDown(event, index)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-sans font-medium transition-colors focus-visible:focus-inset-ring disabled:cursor-not-allowed disabled:opacity-40 ${optionClass}`}
              >
                {option.icon && <span className="shrink-0">{option.icon}</span>}
                <span className="truncate">{option.label}</span>
              </button>
            );
          })}
        </PopupSurface>
      )}
    </div>
  );
}
