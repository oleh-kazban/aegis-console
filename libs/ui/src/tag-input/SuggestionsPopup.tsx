import type { usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { OptionRow } from '../popup/OptionRow';
import { PopupSurface } from '../popup/PopupSurface';
import { getTagDotColor } from '../tag';

import type { TagOption } from './TagInput.types';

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
  popupProps: ReturnType<typeof usePopup>['popupProps'];
  filteredSuggestions: TagOption[];
  highlightedIndex: number;
  popupClassName?: string;
  onSelect: (option: TagOption) => void;
  onHighlight: (index: number) => void;
}

export function SuggestionsPopup({
  id,
  isOpen,
  popupPosition,
  popupProps,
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

  return (
    <PopupSurface
      {...popupProps}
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
    </PopupSurface>
  );
}
