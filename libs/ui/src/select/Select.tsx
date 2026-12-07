import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { ChevronDown, X } from 'lucide-react';

import { Button } from '../button/Button';
import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';

import { type SelectOption, type SelectProps } from './Select.types';
import { findFirstEnabled, handleSelectKeyDown } from './select.utils';
import { SelectPopup } from './SelectPopup';

function renderTriggerContent<T extends string | number>(
  selectedOption: SelectOption<T> | null,
  placeholder: string,
  customRenderValue?: (option: SelectOption<T> | null) => ReactNode,
): ReactNode {
  if (customRenderValue) {
    return <span className="truncate">{customRenderValue(selectedOption)}</span>;
  }
  if (selectedOption) {
    return (
      <span className="truncate text-[var(--color-text-main)] flex items-center gap-2">
        {selectedOption.icon && (
          <span className="shrink-0 text-current">{selectedOption.icon}</span>
        )}
        <span className="truncate">{selectedOption.label}</span>
      </span>
    );
  }
  return <span className="truncate text-[var(--color-text-muted)] select-none">{placeholder}</span>;
}

export function Select<T extends string | number = string>({
  ref,
  id: externalId,
  name,
  label,
  error,
  helperText,
  disabled = false,
  required = false,
  placeholder: placeholderProp,
  clearable = false,
  leftIcon: LeftIcon,
  options,
  value,
  defaultValue,
  onChange,
  renderOption,
  renderValue,
  emptyText,
  'aria-label': ariaLabel,
  className = '',
  popupClassName = '',
  containerClassName = '',
}: SelectProps<T>) {
  const messages = useUiMessages();
  const placeholder = placeholderProp ?? messages.select.placeholder;
  const generatedId = useId();
  const selectId = externalId ?? generatedId;
  const listboxId = `${selectId}-listbox`;

  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState<T | null>(defaultValue ?? null);
  const activeValue = isControlled ? value : uncontrolledValue;

  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const optionsListRef = useRef<HTMLUListElement>(null);

  const buttonRef = useRef<HTMLButtonElement>(null);

  const {
    isOpen,
    open,
    close,
    toggle,
    popupPosition,
    containerRef,
    triggerRef,
    popupProps,
    triggerProps,
    updatePosition,
  } = usePopup<HTMLDivElement>('start', { role: 'listbox', id: listboxId });

  const selectedOption = options.find(opt => opt.value === activeValue) ?? null;

  const handleButtonRef = useMergedRef(buttonRef, ref);

  // Sync position when open and options change
  useEffect(() => {
    if (isOpen) {
      updatePosition();
    }
  }, [isOpen, options, updatePosition]);

  // Close if select gets disabled while open
  useEffect(() => {
    if (disabled && isOpen) {
      close();
    }
  }, [disabled, isOpen, close]);

  const selectOption = useCallback(
    (option: SelectOption<T> | null) => {
      if (disabled) return;
      const nextVal = option ? option.value : null;

      if (!isControlled) {
        setUncontrolledValue(nextVal);
      }
      onChange?.(nextVal, option);
      close();
      buttonRef.current?.focus();
    },
    [disabled, isControlled, onChange, close],
  );

  const handleClear = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (disabled) return;
    selectOption(null);
  };

  // Open with highlighted selection or first enabled
  const handleOpen = useCallback(() => {
    if (disabled) return;
    const selectedIdx = options.findIndex(opt => opt.value === activeValue && !opt.disabled);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : findFirstEnabled(options));
    open();
  }, [disabled, options, activeValue, open]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    handleSelectKeyDown({
      event,
      disabled,
      isOpen,
      options,
      highlightedIndex,
      setHighlightedIndex,
      selectOption,
      open: handleOpen,
      close,
      focusButton: () => buttonRef.current?.focus(),
    });
  };

  // Scroll active option into view inside dropdown
  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && optionsListRef.current) {
      const optionElement = optionsListRef.current.children[highlightedIndex] as HTMLElement;
      optionElement?.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, highlightedIndex]);

  const containerWidthClass = /\bw-\S+/.test(containerClassName) ? '' : 'w-full';

  return (
    <FormField
      ref={containerRef}
      id={selectId}
      label={label}
      hint={helperText}
      error={error}
      required={required}
      disabled={disabled}
      containerClassName={`${containerWidthClass} ${containerClassName}`}
    >
      {name && (
        <input
          type="hidden"
          name={name}
          value={activeValue !== null && activeValue !== undefined ? String(activeValue) : ''}
        />
      )}

      <div
        ref={triggerRef}
        className={`w-full flex items-center justify-between h-9 px-3.5 gap-2 text-xs font-sans text-left ${controlSurfaceClasses(
          { error: Boolean(error), disabled, focusWithin: true },
        )} ${className}`.trim()}
      >
        <button
          {...triggerProps}
          ref={handleButtonRef}
          id={selectId}
          type="button"
          role="combobox"
          aria-activedescendant={
            isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined
          }
          aria-label={ariaLabel}
          aria-invalid={Boolean(error)}
          aria-describedby={getFieldDescribedBy({ id: selectId, hint: helperText, error })}
          disabled={disabled}
          onClick={toggle}
          onKeyDown={handleKeyDown}
          className="flex-1 flex items-center justify-between min-w-0 bg-transparent outline-none cursor-pointer disabled:cursor-not-allowed gap-2 text-left py-1"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {LeftIcon && (
              <LeftIcon
                aria-hidden="true"
                className="w-4 h-4 text-[var(--color-text-muted)] shrink-0 select-none"
              />
            )}

            {renderTriggerContent(selectedOption, placeholder, renderValue)}
          </div>

          <ChevronDown
            aria-hidden="true"
            className={`w-4 h-4 text-[var(--color-text-muted)] transition-transform duration-200 select-none shrink-0 pointer-events-none ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {clearable && selectedOption && !disabled && (
          <Button
            variant="ghost"
            icon={X}
            aria-label={messages.select.clearSelection}
            onClick={handleClear}
            className="h-6! w-6! min-h-6 min-w-6 shrink-0"
          />
        )}
      </div>

      <SelectPopup
        isOpen={isOpen}
        popupProps={popupProps}
        popupPosition={popupPosition}
        popupClassName={popupClassName}
        options={options}
        emptyText={emptyText ?? messages.select.noOptions}
        listboxId={listboxId}
        optionsListRef={optionsListRef}
        label={label}
        ariaLabel={ariaLabel}
        activeValue={activeValue}
        highlightedIndex={highlightedIndex}
        onHighlight={setHighlightedIndex}
        onSelect={selectOption}
        renderOption={renderOption}
      />
    </FormField>
  );
}
