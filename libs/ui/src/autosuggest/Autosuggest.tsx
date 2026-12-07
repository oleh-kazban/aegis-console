import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { Search, X } from 'lucide-react';

import { Button } from '../button/Button';
import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { Loader } from '../loader/Loader';
import { useUiMessages } from '../messages';
import { OptionRow } from '../popup/OptionRow';
import { PopupSurface } from '../popup/PopupSurface';

import type { AutosuggestProps } from './Autosuggest.types';

export type { AutosuggestProps };

export function Autosuggest<T>({
  ref,
  id: externalId,
  name,
  label,
  error,
  required = false,
  disabled = false,
  value,
  onChange,
  items,
  onSelect,
  getOptionLabel,
  getOptionKey,
  renderOption,
  placeholder: placeholderProp,
  minChars = 1,
  emptyText: emptyTextProp,
  loadingText,
  clearLabel,
  isLoading = false,
  className = '',
  containerClassName = '',
  'aria-label': ariaLabel,
}: AutosuggestProps<T>) {
  const messages = useUiMessages();
  const placeholder = placeholderProp ?? messages.autosuggest.placeholder;
  const emptyText = emptyTextProp ?? messages.autosuggest.noResults;
  const generatedId = useId();
  const inputId = externalId ?? generatedId;
  const listboxId = `${inputId}-listbox`;

  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [isSelectionCommitted, setIsSelectionCommitted] = useState(false);
  const optionRefs = useRef<(HTMLElement | null)[]>([]);

  const {
    isOpen,
    open,
    close,
    popupPosition,
    containerRef,
    triggerRef,
    popupRef,
    updatePosition,
    triggerProps,
    popupProps,
  } = usePopup<HTMLInputElement>('start', { role: 'listbox', id: listboxId });

  const handleInputRef = useMergedRef(triggerRef, ref);

  const isQueryMet = value.trim().length >= minChars;
  const isPopupOpen = !disabled && isOpen && isQueryMet;
  const hasOptions = isPopupOpen && !isLoading && items.length > 0;

  // Derive highlighted index during render to guarantee it never outlives current options
  const isHighlightedValid = hasOptions && highlightedIndex >= 0 && highlightedIndex < items.length;
  const effectiveHighlightedIndex = isHighlightedValid ? highlightedIndex : -1;

  // Reposition whenever items or loading status resolves while popup is open
  useEffect(() => {
    if (isPopupOpen) {
      updatePosition();
    }
  }, [items, isLoading, isPopupOpen, updatePosition]);

  // Synchronize popup state if component becomes disabled while open
  useEffect(() => {
    if (disabled && isOpen) {
      close();
    }
  }, [disabled, isOpen, close]);

  const handleOpen = () => {
    if (!disabled && isQueryMet && !isOpen && !isSelectionCommitted) {
      open();
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    setIsSelectionCommitted(false);
    const nextValue = event.target.value;
    onChange(nextValue);
    setHighlightedIndex(-1);

    if (nextValue.trim().length >= minChars) {
      if (!isOpen) {
        open();
      }
    } else {
      if (isOpen) {
        close();
      }
    }
  };

  const handleSelect = (item: T) => {
    setIsSelectionCommitted(true);
    onSelect(item);
    close();
    setHighlightedIndex(-1);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const nextTarget = event.relatedTarget as Node | null;
    if (
      nextTarget &&
      (containerRef.current?.contains(nextTarget) || popupRef.current?.contains(nextTarget))
    ) {
      return;
    }
    close();
    setHighlightedIndex(-1);
  };

  const handleClosedKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (!isQueryMet) return;
    event.preventDefault();
    setIsSelectionCommitted(false);
    open();
    if (items.length > 0) {
      setHighlightedIndex(event.key === 'ArrowDown' ? 0 : items.length - 1);
    }
  };

  const handleOpenKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (items.length > 0) {
          setHighlightedIndex(prev => {
            const current = prev >= 0 && prev < items.length ? prev : -1;
            return (current + 1) % items.length;
          });
        }
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (items.length > 0) {
          setHighlightedIndex(prev => {
            const current = prev >= 0 && prev < items.length ? prev : 0;
            return current <= 0 ? items.length - 1 : current - 1;
          });
        }
        break;
      case 'Enter':
        if (isPopupOpen) {
          event.preventDefault();
          if (effectiveHighlightedIndex >= 0 && effectiveHighlightedIndex < items.length) {
            handleSelect(items[effectiveHighlightedIndex]);
          }
        }
        break;
      case 'Escape':
        close();
        setHighlightedIndex(-1);
        break;
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!isOpen) {
      handleClosedKeyDown(event);
    } else {
      handleOpenKeyDown(event);
    }
  };

  useEffect(() => {
    if (effectiveHighlightedIndex >= 0 && optionRefs.current[effectiveHighlightedIndex]) {
      optionRefs.current[effectiveHighlightedIndex]?.scrollIntoView({
        block: 'nearest',
      });
    }
  }, [effectiveHighlightedIndex]);

  const renderStatus = () => {
    if (isLoading) {
      return (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 px-3 py-2.5 text-xs text-[var(--color-text-muted)]"
        >
          <Loader decorative size="sm" className="text-[var(--color-primary)]" />
          <span>{loadingText ?? messages.autosuggest.searching}</span>
        </div>
      );
    }

    return (
      <div
        role="status"
        aria-live="polite"
        className="px-3 py-2.5 text-xs text-[var(--color-text-muted)]"
      >
        {emptyText}
      </div>
    );
  };

  const renderOptions = () => {
    return items.map((item, index) => {
      const isHighlighted = effectiveHighlightedIndex === index;
      const key = getOptionKey(item);
      const label = getOptionLabel(item);

      return (
        <OptionRow
          key={key}
          as="button"
          id={`${listboxId}-option-${index}`}
          ref={element => {
            optionRefs.current[index] = element;
          }}
          tabIndex={-1}
          highlighted={isHighlighted}
          onMouseEnter={() => setHighlightedIndex(index)}
          onSelect={() => handleSelect(item)}
          onMouseDown={e => {
            e.preventDefault();
            handleSelect(item);
          }}
        >
          {renderOption ? (
            renderOption(item, isHighlighted)
          ) : (
            <span className="truncate">{label}</span>
          )}
        </OptionRow>
      );
    });
  };

  return (
    <FormField
      ref={containerRef}
      id={inputId}
      label={label}
      error={error}
      disabled={disabled}
      containerClassName={containerClassName}
    >
      <div className="relative flex items-center">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] h-4 w-4"
        />

        <input
          {...(isPopupOpen
            ? triggerProps
            : { ...triggerProps, 'aria-expanded': false, 'aria-controls': undefined })}
          ref={handleInputRef}
          id={inputId}
          name={name}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-activedescendant={
            hasOptions && effectiveHighlightedIndex >= 0
              ? `${listboxId}-option-${effectiveHighlightedIndex}`
              : undefined
          }
          aria-invalid={Boolean(error)}
          aria-describedby={getFieldDescribedBy({ id: inputId, error })}
          disabled={disabled}
          required={required}
          value={value}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={handleOpen}
          onBlur={handleBlur}
          onClick={handleOpen}
          placeholder={placeholder}
          className={`w-full h-9 font-sans text-xs text-[var(--color-text-main)] outline-none placeholder:text-[var(--color-text-muted)] [&::-webkit-search-cancel-button]:hidden ${controlSurfaceClasses(
            { error: Boolean(error), disabled },
          )} ${!disabled && value.length > 0 ? 'pl-9 pr-8' : 'pl-9 pr-3.5'} ${className}`.trim()}
        />

        {!disabled && value.length > 0 && (
          <Button
            variant="ghost"
            icon={X}
            aria-label={clearLabel ?? messages.autosuggest.clear}
            onClick={() => {
              setIsSelectionCommitted(false);
              onChange('');
              setHighlightedIndex(-1);
              close();
              triggerRef.current?.focus();
            }}
            className="h-6! w-6! min-h-6 min-w-6 absolute right-1.5 top-1/2 -translate-y-1/2"
          />
        )}
      </div>

      {isPopupOpen && (
        <PopupSurface
          {...popupProps}
          aria-label={ariaLabel ?? messages.autosuggest.suggestions}
          className="p-1"
          style={{
            top: popupPosition?.top ?? 0,
            left: popupPosition?.left ?? 0,
            width: popupPosition?.width ?? 'auto',
            maxWidth: popupPosition?.maxWidth ?? 'none',
            ...(popupPosition ? { maxHeight: popupPosition.maxHeight } : {}),
            visibility: popupPosition ? 'visible' : 'hidden',
          }}
          data-placement={popupPosition?.placement}
        >
          {hasOptions ? renderOptions() : renderStatus()}
        </PopupSurface>
      )}
    </FormField>
  );
}
