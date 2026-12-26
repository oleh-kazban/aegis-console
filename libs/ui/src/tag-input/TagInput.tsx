import {
  type FocusEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { Tag } from '../tag';

import { SuggestionsPopup } from './SuggestionsPopup';
import { type TagInputProps } from './TagInput.types';
import {
  checkDelimiterMatch,
  defaultTransformTag,
  getNextSuggestionIndex,
  normalizeSuggestions,
} from './TagInput.utils';

export function TagInput({
  ref,
  id: externalId,
  name,
  label,
  error,
  helperText,
  placeholder: placeholderProp,
  value,
  onChange,
  suggestions,
  delimiters = ['Enter', ','],
  validateTag,
  transformTag = defaultTransformTag,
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
  const placeholder = placeholderProp ?? messages.tagInput.placeholder;
  const generatedId = useId();
  const inputId = externalId ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [inputValue, setInputValue] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [localError, setLocalError] = useState<string | null>(null);

  const {
    isOpen,
    open,
    close,
    containerRef,
    triggerRef,
    triggerProps,
    popupProps,
    popupPosition,
    updatePosition,
  } = usePopup<HTMLDivElement>('start', { role: 'listbox', id: listboxId });

  const normalized = useMemo(() => normalizeSuggestions(suggestions), [suggestions]);

  const labelByValue = useMemo(
    () => new Map(normalized.map(o => [o.value, o.label])),
    [normalized],
  );
  const isAtMax = maxTags !== undefined && maxTags > 0 && value.length >= maxTags;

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
  }, [close, open, showSuggestions, inputValue, updatePosition]);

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
        setLocalError(messages.tagInput.duplicate);
        return;
      }

      if (maxTags !== undefined && value.length >= maxTags) {
        setLocalError(messages.tagInput.maxTags({ count: maxTags }));
        return;
      }

      if (validateTag) {
        const result = validateTag(tag);
        if (typeof result === 'string') {
          setLocalError(result);
          return;
        }
        if (!result) {
          setLocalError(messages.tagInput.invalid);
          return;
        }
      }

      setLocalError(null);
      onChange([...value, tag]);
      setInputValue('');
      setHighlightedIndex(-1);
    },
    [maxTags, messages, onChange, transformTag, validateTag, value],
  );

  const removeTag = (tagToRemove: string) => {
    if (disabled || readOnly) return;
    setLocalError(null);
    onChange(value.filter(t => t !== tagToRemove));
  };

  const handleSuggestionKeyDown = (e: KeyboardEvent<HTMLInputElement>): boolean => {
    if (!isOpen || filteredSuggestions.length === 0) {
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
      hint={helperText}
      error={displayError ?? undefined}
      disabled={disabled}
      containerClassName={containerClassName}
    >
      {name && value.map(tag => <input key={tag} type="hidden" name={name} value={tag} />)}

      <div
        ref={triggerRef}
        role="presentation"
        onMouseDown={e => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            inputRef.current?.focus();
          }
        }}
        className={`flex flex-wrap items-center min-h-9 px-2.5 py-1 gap-1.5 cursor-text ${surfaceClasses}`}
      >
        {leftIcon && <span className="text-[var(--color-text-muted)] shrink-0">{leftIcon}</span>}

        {value.map(tag => {
          const tagLabel = labelByValue.get(tag) ?? tag;
          return (
            <Tag
              key={tag}
              variant="subtle"
              shape="rounded"
              onRemove={!disabled && !readOnly ? () => removeTag(tag) : undefined}
              removeAriaLabel={messages.tag.removeNamed({ name: tagLabel })}
              className="text-xs"
            >
              {tagLabel}
            </Tag>
          );
        })}

        <input
          {...triggerProps}
          ref={handleInputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && highlightedIndex >= 0 ? `${listboxId}-option-${highlightedIndex}` : undefined
          }
          value={inputValue}
          onChange={e => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          onBlur={handleBlur}
          disabled={disabled}
          readOnly={readOnly || isAtMax}
          aria-disabled={isAtMax && !disabled ? true : undefined}
          placeholder={value.length === 0 ? placeholder : ''}
          aria-invalid={Boolean(displayError)}
          aria-describedby={getFieldDescribedBy({
            id: inputId,
            hint: helperText,
            error: displayError ?? undefined,
          })}
          className={`min-w-20 flex-1 bg-transparent border-0 p-0 text-xs text-[var(--color-text-main)] placeholder:text-[var(--color-text-muted)] outline-none focus:outline-none focus:ring-0 font-sans disabled:cursor-not-allowed ${className}`.trim()}
        />
      </div>

      <SuggestionsPopup
        isOpen={isOpen}
        popupPosition={popupPosition}
        id={listboxId}
        popupProps={popupProps}
        filteredSuggestions={filteredSuggestions}
        highlightedIndex={highlightedIndex}
        popupClassName={popupClassName}
        onSelect={opt => commitTag(opt.value)}
        onHighlight={setHighlightedIndex}
      />
    </FormField>
  );
}
