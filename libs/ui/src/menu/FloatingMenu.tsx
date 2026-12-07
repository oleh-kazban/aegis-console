import { useEffect } from 'react';

import { Check, ChevronDown } from 'lucide-react';

import { Button } from '../button/Button';
import { useMenuKeyboard, useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { PopupSurface } from '../popup/PopupSurface';

import type { FloatingMenuOption, FloatingMenuProps } from './FloatingMenu.types';

export type { FloatingMenuOption, FloatingMenuProps };

function OptionIndicator({
  isSelected,
  indicatorClassName,
}: {
  isSelected: boolean;
  indicatorClassName?: string;
}) {
  if (isSelected) {
    return <Check className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />;
  }
  if (indicatorClassName) {
    return (
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${indicatorClassName}`} />
    );
  }
  return null;
}

export function FloatingMenu<T extends string>({
  ref,
  options,
  value,
  ariaLabel,
  placeholder,
  onChange,
  alignment = 'end',
  disabled = false,
  className = '',
  containerClassName = '',
}: FloatingMenuProps<T>) {
  const messages = useUiMessages();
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

  const currentSelectedOption = options.find(option => option.value === value);

  const handleTriggerRef = useMergedRef(triggerRef, ref);

  useEffect(() => {
    if (disabled && isOpen) {
      close();
    }
  }, [disabled, isOpen, close]);

  const isPositioned = popupPosition !== null;

  const { optionRef, onOptionKeyDown } = useMenuKeyboard({
    isEnabled: options.map(option => !option.disabled),
    count: options.length,
    isOpen,
    isPositioned,
    initialIndex: options.findIndex(option => option.value === value),
  });

  const selectOption = (option: FloatingMenuOption<T>) => {
    if (disabled || option.disabled) return;
    onChange(option.value);
    close();
    triggerRef.current?.focus();
  };

  const displayLabel =
    currentSelectedOption?.label ?? placeholder ?? messages.floatingMenu.placeholder;
  const displayIcon = currentSelectedOption?.icon;
  const isPlaceholder = !currentSelectedOption;

  return (
    <div ref={containerRef} className={`relative inline-block ${containerClassName}`.trim()}>
      <Button
        {...triggerProps}
        ref={handleTriggerRef}
        rightIcon={ChevronDown}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={toggle}
        className={`${className} ${currentSelectedOption?.className ?? ''}`.trim()}
      >
        {displayIcon && <span className="shrink-0">{displayIcon}</span>}
        <span
          className={`truncate ${isPlaceholder ? 'text-[var(--color-text-muted)] select-none' : ''}`.trim()}
        >
          {displayLabel}
        </span>
      </Button>

      {isOpen && (
        <PopupSurface
          {...popupProps}
          aria-label={ariaLabel}
          className="min-w-36 p-1 text-xs"
          style={{
            top: popupPosition?.top ?? 0,
            left: popupPosition?.left ?? 0,
            ...(popupPosition ? { maxHeight: popupPosition.maxHeight } : {}),
            visibility: popupPosition ? 'visible' : 'hidden',
          }}
          data-placement={popupPosition?.placement}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                ref={optionRef(index)}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                disabled={option.disabled}
                onClick={() => selectOption(option)}
                onKeyDown={event => onOptionKeyDown(event, index)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-sans font-medium transition-colors focus-visible:focus-inset-ring disabled:cursor-not-allowed disabled:opacity-40 ${
                  isSelected
                    ? 'bg-[var(--color-primary)]/10 text-[var(--color-primary)]'
                    : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-main)]'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  {option.icon && <span className="shrink-0">{option.icon}</span>}
                  <span className="truncate">{option.label}</span>
                </div>
                <OptionIndicator
                  isSelected={isSelected}
                  indicatorClassName={option.indicatorClassName}
                />
              </button>
            );
          })}
        </PopupSurface>
      )}
    </div>
  );
}
