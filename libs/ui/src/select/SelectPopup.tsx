import { type ReactNode, type Ref } from 'react';

import { Check } from 'lucide-react';

import { type usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { OptionRow } from '../popup/OptionRow';
import { PopupSurface } from '../popup/PopupSurface';

import { type SelectOption } from './Select.types';

interface OptionListItemProps<T extends string | number> {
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

function OptionListItem<T extends string | number>({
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

interface SelectPopupProps<T extends string | number> {
  isOpen: boolean;
  popupProps: ReturnType<typeof usePopup>['popupProps'];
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

export function SelectPopup<T extends string | number>({
  isOpen,
  popupProps,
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

  return (
    <PopupSurface
      {...popupProps}
      aria-label={label ?? ariaLabel ?? messages.select.options}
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
        <ul ref={optionsListRef} role="presentation" className="space-y-0.5 outline-none">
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
    </PopupSurface>
  );
}
