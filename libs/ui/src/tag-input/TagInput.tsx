import {
  type FocusEvent,
  type KeyboardEvent,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { OptionRow } from '../popup/OptionRow';
import { PopupSurface } from '../popup/PopupSurface';
import { getTagDotColor, Tag } from '../tag';

import { type TagInputProps, type TagOption } from './TagInput.types';

function normalizeSuggestions(suggestions?: (string | TagOption)[]): TagOption[] {
  if (!suggestions) return [];
  return suggestions.map(s => (typeof s === 'string' ? { value: s, label: s } : s));
}

interface SuggestionsPopupProps {
  id: string;
  isOpen: boolean;
  popupPosition: {
    top: number;
    left: number;
    width?: number;
    maxWidth?: number;
    maxHeight?: number;
  } | null;
  popupRef: Ref<HTMLDivElement>;
  filteredSuggestions: TagOption[];
  highlightedIndex: number;
  popupClassName?: string;
  onSelect: (option: TagOption) => void;
  onHighlight: (index: number) => void;
}

function SuggestionsPopup({
  id,
  isOpen,
  popupPosition,
  popupRef,
  filteredSuggestions,
  highlightedIndex,
  popupClassName = '',
  onSelect,
  onHighlight,
}: SuggestionsPopupProps) {
  const messages = useUiMessages();
  if (!isOpen || filteredSuggestions.length === 0) {
    return null;
  }

  const popupWidth = popupPosition ? `${popupPosition.width}px` : 'auto';
  const popupMaxWidth = popupPosition?.maxWidth ? `${popupPosition.maxWidth}px` : 'none';
  const popupMaxHeight = popupPosition?.maxHeight ? `${popupPosition.maxHeight}px` : undefined;
  const popupTop = popupPosition ? `${popupPosition.top}px` : '0px';
  const popupLeft = popupPosition ? `${popupPosition.left}px` : '0px';

  return createPortal(
    <PopupSurface
      ref={popupRef}
      id={id}
      role="listbox"
      aria-label={messages.tagInput.suggestions}
      style={{
        top: popupTop,
        left: popupLeft,
        width: popupWidth,
        maxWidth: popupMaxWidth,
        maxHeight: popupMaxHeight,
        visibility: popupPosition ? 'visible' : 'hidden',
      }}
      className={`p-1 max-h-60 space-y-0.5 ${popupClassName}`.trim()}
    >
      {filteredSuggestions.map((opt, idx) => {
        const isHighlighted = idx === highlightedIndex;

        return (
          <OptionRow
            key={opt.value}
            as="button"
            id={`${id}-option-${idx}`}
            highlighted={isHighlighted}
            disabled={opt.disabled}
            onMouseEnter={() => {
              if (!opt.disabled) {
                onHighlight(idx);
              }
            }}
            onMouseDown={e => {
              e.preventDefault();
              if (!opt.disabled) {
                onSelect(opt);
              }
            }}
            trailing={
              opt.color && (
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: getTagDotColor(opt.color),
                  }}
                />
              )
            }
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {opt.icon && <span className="shrink-0 text-current">{opt.icon}</span>}
              <div className="min-w-0 flex-1">
                <span className="truncate block font-medium">{opt.label}</span>
                {opt.description && (
                  <span className="text-caption text-[var(--color-text-muted)] block truncate mt-0.5 font-normal">
                    {opt.description}
                  </span>
                )}
              </div>
            </div>
          </OptionRow>
        );
      })}
    </PopupSurface>,
    document.body,
  );
}

function checkDelimiterMatch(key: string, delimiters: string[]): boolean {
  return delimiters.includes(key);
}

function getNextSuggestionIndex(key: string, currentIndex: number, options: TagOption[]): number {
  const total = options.length;
  if (total === 0) return -1;
  let step = 0;
  if (key === 'ArrowDown') {
    step = 1;
  } else if (key === 'ArrowUp') {
    step = -1;
  }
  if (step === 0) return -1;

  let next = currentIndex;
  for (let i = 0; i < total; i++) {
    next = (next + step + total) % total;
    if (!options[next].disabled) {
      return next;
    }
  }
  return -1;
}

export function TagInput({
  ref,
  id: externalId,
  label,
  error,
  placeholder = 'Add tag...',
  value,
  onChange,
  suggestions,
  delimiters = ['Enter', ','],
  validateTag,
  transformTag = (s: string) => s.trim(),
  maxTags,
  addOnBlur = false,
  leftIcon,
  disabled = false,
  readOnly = false,
  containerClassName = '',
  popupClassName = '',
  className = '',
}: TagInputProps) {
  const messages = useUiMessages();
  const generatedId = useId();
  const inputId = externalId ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [inputValue, setInputValue] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [localError, setLocalError] = useState<string | null>(null);

  const { open, close, containerRef, triggerRef, popupRef, popupPosition, updatePosition } =
    usePopup<HTMLDivElement>('start');

  const normalized = useMemo(() => normalizeSuggestions(suggestions), [suggestions]);

  const filteredSuggestions = useMemo(() => {
    const trimmed = inputValue.trim().toLowerCase();
    if (!trimmed) return [];
    return normalized.filter(
      opt => !value.includes(opt.value) && opt.label.toLowerCase().includes(trimmed),
    );
  }, [inputValue, normalized, value]);

  const showSuggestions = isFocused && !disabled && !readOnly && filteredSuggestions.length > 0;

  useEffect(() => {
    if (showSuggestions) {
      open();
      updatePosition();
    } else {
      close();
    }
  }, [close, open, showSuggestions, updatePosition]);

  useEffect(() => {
    if (showSuggestions) {
      updatePosition();
    }
  }, [showSuggestions, value, updatePosition]);

  const handleInputRef = useMergedRef(inputRef, ref);

  const commitTag = useCallback(
    (rawTag: string) => {
      const tag = transformTag(rawTag);
      if (!tag) return;

      if (value.includes(tag)) {
        setLocalError('Tag already added');
        return;
      }

      if (maxTags !== undefined && value.length >= maxTags) {
        setLocalError(`Maximum ${maxTags} tags allowed`);
        return;
      }

      if (validateTag) {
        const result = validateTag(tag);
        if (typeof result === 'string') {
          setLocalError(result);
          return;
        }
        if (!result) {
          setLocalError('Invalid tag');
          return;
        }
      }

      setLocalError(null);
      onChange([...value, tag]);
      setInputValue('');
      setHighlightedIndex(-1);
    },
    [maxTags, onChange, transformTag, validateTag, value],
  );

  const removeTag = (tagToRemove: string) => {
    if (disabled || readOnly) return;
    setLocalError(null);
    onChange(value.filter(t => t !== tagToRemove));
  };

  const handleSuggestionKeyDown = (e: KeyboardEvent<HTMLInputElement>): boolean => {
    if (!showSuggestions || filteredSuggestions.length === 0) {
      return false;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => getNextSuggestionIndex(e.key, prev, filteredSuggestions));
      return true;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setHighlightedIndex(-1);
      return true;
    }

    if (e.key === 'Enter' && highlightedIndex >= 0) {
      e.preventDefault();
      const option = filteredSuggestions[highlightedIndex];
      if (option && !option.disabled) {
        commitTag(option.value);
      }
      return true;
    }

    return false;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || readOnly) return;

    if (e.key === 'Backspace' && inputValue === '' && value.length > 0) {
      e.preventDefault();
      removeTag(value[value.length - 1]);
      return;
    }

    if (handleSuggestionKeyDown(e)) {
      return;
    }

    if (checkDelimiterMatch(e.key, delimiters) && inputValue.trim()) {
      e.preventDefault();
      commitTag(inputValue);
    }
  };

  const handleFocus = () => {
    setIsFocused(true);
    setLocalError(null);
  };

  const handleBlur = (e: FocusEvent<HTMLInputElement>) => {
    const relatedTarget = e.relatedTarget as HTMLElement | null;
    if (relatedTarget?.closest('[role="listbox"]')) return;

    setIsFocused(false);
    if (addOnBlur && inputValue.trim()) {
      commitTag(inputValue);
    }
  };

  const displayError = error ?? localError;
  const surfaceClasses = controlSurfaceClasses({
    error: Boolean(displayError),
    disabled,
    focusWithin: true,
  });

  return (
    <FormField
      ref={containerRef}
      id={inputId}
      label={label}
      error={displayError ?? undefined}
      disabled={disabled}
      containerClassName={containerClassName}
    >
      <div
        ref={triggerRef}
        className={`flex flex-wrap items-center min-h-9 px-2.5 py-1 gap-1.5 cursor-text ${surfaceClasses}`}
      >
        {leftIcon && <span className="text-[var(--color-text-muted)] shrink-0">{leftIcon}</span>}

        {value.map(tag => (
          <Tag
            key={tag}
            variant="subtle"
            shape="rounded"
            onRemove={!disabled && !readOnly ? () => removeTag(tag) : undefined}
            removeAriaLabel={messages.tag.removeNamed({ name: tag })}
            className="text-xs"
          >
            {tag}
          </Tag>
        ))}

        {(!maxTags || value.length < maxTags) && (
          <input
            ref={handleInputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showSuggestions}
            aria-controls={showSuggestions ? listboxId : undefined}
            aria-activedescendant={
              showSuggestions && highlightedIndex >= 0
                ? `${listboxId}-option-${highlightedIndex}`
                : undefined
            }
            value={inputValue}
            onChange={e => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={handleFocus}
            onBlur={handleBlur}
            disabled={disabled}
            readOnly={readOnly}
            placeholder={value.length === 0 ? placeholder : ''}
            aria-invalid={Boolean(displayError)}
            aria-describedby={getFieldDescribedBy({
              id: inputId,
              error: displayError ?? undefined,
            })}
            className={`min-w-20 flex-1 bg-transparent border-0 p-0 text-xs text-[var(--color-text-main)] placeholder:text-[var(--color-text-muted)] outline-none focus:outline-none focus:ring-0 font-sans disabled:cursor-not-allowed ${className}`.trim()}
          />
        )}
      </div>

      <SuggestionsPopup
        id={listboxId}
        isOpen={showSuggestions}
        popupPosition={popupPosition}
        popupRef={popupRef}
        filteredSuggestions={filteredSuggestions}
        highlightedIndex={highlightedIndex}
        popupClassName={popupClassName}
        onSelect={opt => commitTag(opt.value)}
        onHighlight={setHighlightedIndex}
      />
    </FormField>
  );
}
