import { type KeyboardEvent, type MouseEvent, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import { Check, ChevronDown, Search, X } from 'lucide-react';

import { Button } from '../button/Button';
import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { OptionRow } from '../popup/OptionRow';
import { PopupSurface } from '../popup/PopupSurface';
import { getTagDotColor, Tag } from '../tag';

import { type TagOption, type TagSelectProps } from './TagInput.types';

interface TagSelectOptionItemProps {
  id?: string;
  option: TagOption;
  isSelected: boolean;
  isHighlighted: boolean;
  disabled: boolean;
  onToggle: (option: TagOption) => void;
  onMouseEnter: () => void;
}

function TagSelectOptionItem({
  id,
  option,
  isSelected,
  isHighlighted,
  disabled,
  onToggle,
  onMouseEnter,
}: TagSelectOptionItemProps) {
  return (
    <OptionRow
      as="button"
      id={id}
      selected={isSelected}
      highlighted={isHighlighted}
      disabled={Boolean(disabled || option.disabled)}
      onMouseEnter={onMouseEnter}
      onSelect={() => onToggle(option)}
      trailing={
        option.color && (
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor: getTagDotColor(option.color),
            }}
          />
        )
      }
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div
          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
            isSelected
              ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-primary-fg)]'
              : 'border-[var(--color-border)] bg-[var(--color-surface)]'
          }`}
        >
          {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
        </div>
        {option.icon && <span className="shrink-0 text-current">{option.icon}</span>}
        <div className="min-w-0 flex-1">
          <span className="truncate block font-medium">{option.label}</span>
          {option.description && (
            <span className="text-caption text-[var(--color-text-muted)] block truncate mt-0.5 font-normal">
              {option.description}
            </span>
          )}
        </div>
      </div>
    </OptionRow>
  );
}

export function TagSelect({
  ref,
  id: externalId,
  name,
  label,
  error,
  placeholder = 'Select options...',
  options,
  value,
  onChange,
  searchPlaceholder = 'Search options...',
  emptyText = 'No options found',
  maxSelections,
  clearable = true,
  disabled = false,
  readOnly = false,
  containerClassName = '',
  popupClassName = '',
  className = '',
}: TagSelectProps) {
  const messages = useUiMessages();
  const generatedId = useId();
  const selectId = externalId ?? generatedId;
  const listboxId = `${selectId}-listbox`;
  const searchInputId = `${selectId}-search`;

  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const { isOpen, toggle, close, containerRef, triggerRef, popupRef, popupPosition } =
    usePopup<HTMLDivElement>('start');

  const optionsMap = useMemo(() => {
    const map = new Map<string, TagOption>();
    options.forEach(opt => map.set(opt.value, opt));
    return map;
  }, [options]);

  const filteredOptions = useMemo(() => {
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) return options;
    return options.filter(opt => opt.label.toLowerCase().includes(trimmed));
  }, [options, searchQuery]);

  const handleContainerRef = useMergedRef(triggerRef, ref);

  const toggleOption = (option: TagOption) => {
    if (disabled || readOnly || option.disabled) return;

    if (value.includes(option.value)) {
      onChange(value.filter(v => v !== option.value));
    } else {
      if (maxSelections !== undefined && value.length >= maxSelections) {
        return;
      }
      onChange([...value, option.value]);
    }
  };

  const removeValue = (valToRemove: string, e?: MouseEvent) => {
    e?.stopPropagation();
    if (disabled || readOnly) return;
    onChange(value.filter(v => v !== valToRemove));
  };

  const handleClearAll = (e: MouseEvent) => {
    e.stopPropagation();
    if (disabled || readOnly) return;
    onChange([]);
  };

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || readOnly) return;

    if (!isOpen) {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        toggle();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev < filteredOptions.length - 1 ? prev + 1 : 0));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev > 0 ? prev - 1 : filteredOptions.length - 1));
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
        toggleOption(filteredOptions[highlightedIndex]);
      }
    }
  };

  const handlePopupKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      triggerRef.current?.focus();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev < filteredOptions.length - 1 ? prev + 1 : 0));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev > 0 ? prev - 1 : filteredOptions.length - 1));
      return;
    }

    if (e.key === 'Enter' && filteredOptions[highlightedIndex]) {
      e.preventDefault();
      toggleOption(filteredOptions[highlightedIndex]);
    }
  };

  const surfaceClasses = controlSurfaceClasses({ error: Boolean(error), disabled });

  return (
    <FormField
      ref={containerRef}
      id={selectId}
      label={label}
      error={error}
      disabled={disabled}
      containerClassName={containerClassName}
    >
      {name && value.map(val => <input key={val} type="hidden" name={name} value={val} />)}

      <div
        ref={handleContainerRef}
        id={selectId}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={
          isOpen && highlightedIndex >= 0 && filteredOptions.length > 0
            ? `${listboxId}-opt-${highlightedIndex}`
            : undefined
        }
        aria-invalid={Boolean(error)}
        aria-describedby={getFieldDescribedBy({ id: selectId, error })}
        tabIndex={disabled ? -1 : 0}
        onClick={!disabled && !readOnly ? toggle : undefined}
        onKeyDown={handleTriggerKeyDown}
        className={`flex items-center justify-between min-h-9 px-2.5 py-1 gap-1.5 ${surfaceClasses} ${disabled ? '' : 'cursor-pointer'} ${className}`.trim()}
      >
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {value.length === 0 ? (
            <span className="text-xs text-[var(--color-text-muted)] select-none">
              {placeholder}
            </span>
          ) : (
            value.map(val => {
              const opt = optionsMap.get(val);
              const optLabel = opt?.label ?? val;
              return (
                <Tag
                  key={val}
                  variant="subtle"
                  shape="rounded"
                  color={opt?.color}
                  onRemove={!disabled && !readOnly ? e => removeValue(val, e) : undefined}
                  removeAriaLabel={messages.tag.removeNamed({ name: optLabel })}
                  className="text-xs"
                >
                  {optLabel}
                </Tag>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 text-[var(--color-text-muted)] ml-1">
          {clearable && value.length > 0 && !disabled && !readOnly && (
            <Button
              variant="ghost"
              icon={X}
              aria-label={messages.tagSelect.clearAll}
              onClick={handleClearAll}
              className="h-6! w-6! min-h-6 min-w-6"
            />
          )}
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
          />
        </div>
      </div>

      {isOpen &&
        createPortal(
          <PopupSurface
            ref={popupRef}
            id={listboxId}
            role="listbox"
            tabIndex={-1}
            aria-multiselectable="true"
            aria-label={label ?? messages.tagSelect.options}
            onKeyDown={handlePopupKeyDown}
            style={{
              top: popupPosition?.top ?? 0,
              left: popupPosition?.left ?? 0,
              width: Math.max(popupPosition?.width ?? 0, 220),
              visibility: popupPosition ? 'visible' : 'hidden',
            }}
            className={`p-2 select-none flex flex-col gap-1.5 ${popupClassName}`.trim()}
          >
            {/* Search filter input */}
            <div className="relative flex items-center">
              <Search
                aria-hidden="true"
                className="w-3.5 h-3.5 absolute left-2 text-[var(--color-text-muted)] pointer-events-none"
              />
              <input
                id={searchInputId}
                type="text"
                value={searchQuery}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                placeholder={searchPlaceholder}
                className="w-full pl-7 pr-7 py-1 text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 text-[var(--color-text-main)] placeholder:text-[var(--color-text-muted)] focus:focus-ring focus:border-[var(--color-primary)]"
              />
              {searchQuery && (
                <Button
                  variant="ghost"
                  icon={X}
                  aria-label={messages.tagSelect.clearSearch}
                  onClick={() => setSearchQuery('')}
                  className="h-6! w-6! min-h-6 min-w-6 absolute right-0.5"
                />
              )}
            </div>

            {/* Options List */}
            <div className="max-h-60 overflow-y-auto space-y-0.5 pr-0.5">
              {filteredOptions.length === 0 ? (
                <div className="py-4 text-center text-xs text-[var(--color-text-muted)]">
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => (
                  <TagSelectOptionItem
                    key={opt.value}
                    id={`${listboxId}-opt-${idx}`}
                    option={opt}
                    isSelected={value.includes(opt.value)}
                    isHighlighted={idx === highlightedIndex}
                    disabled={
                      !value.includes(opt.value) &&
                      maxSelections !== undefined &&
                      value.length >= maxSelections
                    }
                    onToggle={toggleOption}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                  />
                ))
              )}
            </div>
          </PopupSurface>,
          document.body,
        )}
    </FormField>
  );
}
