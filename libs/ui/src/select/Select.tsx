import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { Check, ChevronDown, X } from 'lucide-react';

import { Button } from '../button/Button';
import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { OptionRow } from '../popup/OptionRow';
import { PopupSurface } from '../popup/PopupSurface';

import { type SelectOption, type SelectProps } from './Select.types';

function renderTriggerContent<T>(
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

function findNextEnabled<T>(options: SelectOption<T>[], startIndex: number, step: 1 | -1): number {
  if (options.length === 0) return -1;
  let count = 0;
  let curr = startIndex;
  while (count < options.length) {
    curr = (curr + step + options.length) % options.length;
    if (!options[curr].disabled) {
      return curr;
    }
    count++;
  }
  return -1;
}

function findFirstEnabled<T>(options: SelectOption<T>[]): number {
  for (let i = 0; i < options.length; i++) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

function findLastEnabled<T>(options: SelectOption<T>[]): number {
  for (let i = options.length - 1; i >= 0; i--) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

function getNavigatedIndex<T>(
  key: string,
  options: SelectOption<T>[],
  currentIndex: number,
): number | null {
  switch (key) {
    case 'ArrowDown':
      return findNextEnabled(options, currentIndex, 1);
    case 'ArrowUp':
      return findNextEnabled(options, currentIndex, -1);
    case 'Home':
      return findFirstEnabled(options);
    case 'End':
      return findLastEnabled(options);
    default:
      return null;
  }
}

interface SelectKeyDownParams<T> {
  event: KeyboardEvent<HTMLButtonElement>;
  disabled: boolean;
  isOpen: boolean;
  options: SelectOption<T>[];
  highlightedIndex: number;
  setHighlightedIndex: (value: number | ((prev: number) => number)) => void;
  selectOption: (option: SelectOption<T>) => void;
  open: () => void;
  close: () => void;
  focusButton: () => void;
}

function handleSelectKeyDown<T>({
  event,
  disabled,
  isOpen,
  options,
  highlightedIndex,
  setHighlightedIndex,
  selectOption,
  open,
  close,
  focusButton,
}: SelectKeyDownParams<T>) {
  if (disabled) return;

  if (!isOpen) {
    const isNavigationKey =
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Enter' ||
      event.key === ' ';

    if (isNavigationKey) {
      event.preventDefault();
      open();
    }
    return;
  }

  const navIndex = getNavigatedIndex(event.key, options, highlightedIndex);
  if (navIndex !== null) {
    event.preventDefault();
    setHighlightedIndex(navIndex);
    return;
  }

  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    const option = options[highlightedIndex];
    if (option && !option.disabled) {
      selectOption(option);
    }
    return;
  }

  if (event.key === 'Escape') {
    event.preventDefault();
    close();
    focusButton();
    return;
  }

  if (event.key === 'Tab') {
    close();
  }
}

interface OptionListItemProps<T> {
  id: string;
  option: SelectOption<T>;
  isSelected: boolean;
  isHighlighted: boolean;
  onHighlight: () => void;
  onSelect: () => void;
  renderOption?: (
    option: SelectOption<T>,
    isSelected: boolean,
    isHighlighted: boolean,
  ) => ReactNode;
}

function OptionListItem<T>({
  id,
  option,
  isSelected,
  isHighlighted,
  onHighlight,
  onSelect,
  renderOption,
}: OptionListItemProps<T>) {
  return (
    <OptionRow
      as="li"
      id={id}
      selected={isSelected}
      highlighted={isHighlighted}
      disabled={option.disabled}
      onMouseEnter={() => {
        if (!option.disabled) {
          onHighlight();
        }
      }}
      onSelect={onSelect}
      trailing={
        <div className="flex items-center gap-2 shrink-0">
          {option.badge !== undefined && (
            <span className="text-caption font-mono px-1.5 py-0.5 rounded-full bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] border border-[var(--color-border)]/50">
              {option.badge}
            </span>
          )}
          {isSelected && (
            <Check aria-hidden="true" className="w-4 h-4 text-[var(--color-primary)]" />
          )}
        </div>
      }
    >
      {renderOption ? (
        renderOption(option, isSelected, isHighlighted)
      ) : (
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {option.icon && <span className="shrink-0 text-current">{option.icon}</span>}
          <div className="min-w-0 flex-1">
            <span className="truncate block">{option.label}</span>
            {option.description && (
              <span className="text-caption text-[var(--color-text-muted)] block truncate mt-0.5">
                {option.description}
              </span>
            )}
          </div>
        </div>
      )}
    </OptionRow>
  );
}

interface SelectPopupProps<T> {
  isOpen: boolean;
  popupRef: Ref<HTMLDivElement>;
  popupPosition: {
    top: number;
    left: number;
    width?: number;
    maxWidth?: number;
    maxHeight?: number;
  } | null;
  popupClassName: string;
  options: SelectOption<T>[];
  emptyText: string;
  listboxId: string;
  optionsListRef: Ref<HTMLUListElement>;
  label?: string;
  ariaLabel?: string;
  activeValue: T | null;
  highlightedIndex: number;
  onHighlight: (index: number) => void;
  onSelect: (option: SelectOption<T>) => void;
  renderOption?: (
    option: SelectOption<T>,
    isSelected: boolean,
    isHighlighted: boolean,
  ) => ReactNode;
}

function SelectPopup<T>({
  isOpen,
  popupRef,
  popupPosition,
  popupClassName,
  options,
  emptyText,
  listboxId,
  optionsListRef,
  label,
  ariaLabel,
  activeValue,
  highlightedIndex,
  onHighlight,
  onSelect,
  renderOption,
}: SelectPopupProps<T>) {
  const messages = useUiMessages();
  if (!isOpen) return null;

  const popupWidth = popupPosition ? `${popupPosition.width}px` : 'auto';
  const popupMaxWidth = popupPosition ? `${popupPosition.maxWidth}px` : 'none';
  const popupMaxHeight = popupPosition ? `${popupPosition.maxHeight}px` : undefined;
  const popupTop = popupPosition ? `${popupPosition.top}px` : '0px';
  const popupLeft = popupPosition ? `${popupPosition.left}px` : '0px';

  return createPortal(
    <PopupSurface
      ref={popupRef}
      style={{
        top: popupTop,
        left: popupLeft,
        width: popupWidth,
        maxWidth: popupMaxWidth,
        maxHeight: popupMaxHeight,
        visibility: popupPosition ? 'visible' : 'hidden',
      }}
      className={`p-1 ${popupClassName}`.trim()}
    >
      {options.length === 0 ? (
        <div className="px-3 py-4 text-xs text-center text-[var(--color-text-muted)] select-none">
          {emptyText}
        </div>
      ) : (
        <ul
          ref={optionsListRef}
          id={listboxId}
          role="listbox"
          aria-label={label ?? ariaLabel ?? messages.select.options}
          tabIndex={-1}
          className="space-y-0.5 outline-none"
        >
          {options.map((option, index) => (
            <OptionListItem
              key={String(option.value)}
              id={`${listboxId}-opt-${index}`}
              option={option}
              isSelected={option.value === activeValue}
              isHighlighted={index === highlightedIndex}
              onHighlight={() => onHighlight(index)}
              onSelect={() => onSelect(option)}
              renderOption={renderOption}
            />
          ))}
        </ul>
      )}
    </PopupSurface>,
    document.body,
  );
}

export function Select<T = string>({
  ref,
  id: externalId,
  name,
  label,
  error,
  helperText,
  disabled = false,
  required = false,
  placeholder = 'Select an option...',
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
    popupRef,
    updatePosition,
  } = usePopup<HTMLDivElement>('start');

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
          ref={handleButtonRef}
          id={selectId}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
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
        popupRef={popupRef}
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
