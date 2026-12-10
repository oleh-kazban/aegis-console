import { type CSSProperties, type InvalidEvent, useEffect, useId, useState } from 'react';
import { type ClassNames, DayPicker } from 'react-day-picker';

import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

import { Button } from '../button/Button';
import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { PopupSurface } from '../popup/PopupSurface';
import { formatDateOnly, parseDateOnly, toDateOnlyString } from '../utils';

import { resolveDayPickerLocale } from './date-picker.utils';
import type { DatePickerProps } from './DatePicker.types';

import 'react-day-picker/style.css';

const NAV_BUTTON_CLASS =
  'pointer-events-auto h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-main)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed';

const RDP_CLASS_NAMES: Partial<ClassNames> = {
  root: 'p-3 font-sans text-xs',
  months: 'relative',
  month: 'space-y-2',
  month_caption: 'flex items-center justify-center h-7 mb-2',
  caption_label: 'text-xs font-semibold text-[var(--color-text-main)] select-none',
  nav: 'flex items-center justify-between absolute inset-x-0 top-0 h-7 pointer-events-none z-10',
  button_previous: NAV_BUTTON_CLASS,
  button_next: NAV_BUTTON_CLASS,
  month_grid: 'w-full border-collapse',
  weekdays: '',
  weekday:
    'w-8 h-7 text-center align-middle text-micro font-medium text-[var(--color-text-muted)] uppercase tracking-wider select-none',
  weeks: '',
  week: '',
  day: 'w-8 h-8 text-center align-middle p-0',
  day_button:
    'w-7 h-7 mx-auto flex items-center justify-center rounded-lg text-xs font-normal text-[var(--color-text-main)] hover:bg-[var(--color-surface-hover)] transition-colors focus-visible:focus-ring select-none',
  today: '[&>button]:font-semibold [&>button]:text-[var(--color-primary)]',
  selected:
    '[&>button]:bg-[var(--color-primary)] [&>button]:text-[var(--color-primary-fg)] [&>button]:font-medium [&>button]:hover:bg-[var(--color-primary-hover)]',
  outside: '[&>button]:opacity-35 [&>button]:text-[var(--color-text-muted)]',
  disabled: '[&>button]:opacity-25 [&>button]:cursor-not-allowed [&>button]:hover:bg-transparent',
  hidden: 'invisible',
};

function getCurrentFormValidationMessage(
  validation: { value: string; message: string } | null,
  value: string | undefined,
): string | undefined {
  return validation?.value === (value ?? '') ? validation.message : undefined;
}

export function DatePicker({
  ref,
  id: externalId,
  name,
  value,
  minDate,
  maxDate,
  placeholder: placeholderProp,
  label,
  error,
  className = '',
  containerClassName = '',
  ariaLabel,
  locale,
  weekStartsOn,
  requiredMessage,
  rangeMessage,
  alignment = 'start',
  disabled = false,
  required = false,
  onChange,
  onBlur,
}: DatePickerProps) {
  const messages = useUiMessages();
  const placeholder = placeholderProp ?? messages.datePicker.select;
  const generatedId = useId();
  const inputId = externalId ?? generatedId;
  const labelId = `${inputId}-label`;
  const valueId = `${inputId}-value`;
  const {
    isOpen,
    close,
    toggle,
    popupPosition,
    containerRef,
    triggerRef,
    popupRef,
    triggerProps,
    popupProps,
  } = usePopup(alignment, { role: 'dialog' });
  const isPopupOpen = !disabled && isOpen;
  const isPositioned = popupPosition !== null;
  const [formValidation, setFormValidation] = useState<{ value: string; message: string } | null>(
    null,
  );
  const selected = value ? parseDateOnly(value) : undefined;
  const startDate = minDate ? parseDateOnly(minDate) : undefined;
  const endDate = maxDate ? parseDateOnly(maxDate) : undefined;
  const formValidationMessage = getCurrentFormValidationMessage(formValidation, value);
  const displayedError = error ?? formValidationMessage;

  const handleTriggerRef = useMergedRef(triggerRef, ref);

  useEffect(() => {
    if (isPopupOpen && isPositioned) {
      const popup = popupRef.current;
      (
        popup?.querySelector<HTMLButtonElement>(
          '[role="gridcell"][aria-selected="true"] button:not([disabled])',
        ) ??
        popup?.querySelector<HTMLButtonElement>(
          '[role="gridcell"][data-today] button:not([disabled])',
        ) ??
        popup?.querySelector<HTMLButtonElement>('[role="grid"] button:not([disabled])')
      )?.focus();
    }
  }, [isPopupOpen, isPositioned, popupRef]);

  // Dismiss popup if component becomes disabled while open
  useEffect(() => {
    if (disabled && isOpen) {
      close();
    }
  }, [disabled, isOpen, close]);

  const handleSelect = (date: Date | undefined) => {
    if (disabled) return;
    setFormValidation(null);
    onChange(date ? toDateOnlyString(date) : undefined);
    close();
    triggerRef.current?.focus();
  };

  const handleFormInvalid = (event: InvalidEvent<HTMLInputElement>) => {
    event.preventDefault();
    setFormValidation({
      value: value ?? '',
      message: event.currentTarget.validity.valueMissing
        ? (requiredMessage ?? messages.datePicker.required)
        : (rangeMessage ?? messages.datePicker.outOfRange),
    });
    triggerRef.current?.focus();
  };

  return (
    <FormField
      ref={containerRef}
      id={inputId}
      label={label}
      labelId={labelId}
      error={displayedError}
      disabled={disabled}
      containerClassName={containerClassName}
    >
      <div className="relative">
        <input
          type="date"
          name={name}
          value={value ?? ''}
          min={minDate}
          max={maxDate}
          required={required}
          disabled={disabled}
          tabIndex={-1}
          aria-hidden="true"
          onChange={() => {}}
          onInvalid={handleFormInvalid}
          className="sr-only"
        />
        <button
          {...triggerProps}
          ref={handleTriggerRef}
          id={inputId}
          type="button"
          aria-label={label ? undefined : (ariaLabel ?? messages.datePicker.select)}
          aria-labelledby={label ? `${labelId} ${valueId}` : undefined}
          aria-invalid={Boolean(displayedError)}
          aria-describedby={getFieldDescribedBy({ id: inputId, error: displayedError })}
          onClick={toggle}
          onBlur={onBlur}
          disabled={disabled}
          className={`inline-flex h-9 w-full items-center justify-between gap-2 font-sans text-xs text-[var(--color-text-main)] hover:bg-[var(--color-surface-subtle)] ${
            value && !disabled ? 'pl-3.5 pr-8' : 'px-3.5'
          } ${controlSurfaceClasses({ error: Boolean(displayedError), disabled })} ${className}`.trim()}
        >
          <span className="flex items-center gap-2 truncate">
            <Calendar className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]" />
            <span id={valueId} className="truncate">
              {value ? formatDateOnly(value) : placeholder}
            </span>
          </span>
        </button>

        {value && !disabled && (
          <Button
            variant="ghost"
            icon={X}
            aria-label={messages.datePicker.clear}
            onClick={e => {
              e.stopPropagation();
              handleSelect(undefined);
            }}
            className="h-6! w-6! min-h-6 min-w-6 absolute right-1.5 top-1/2 -translate-y-1/2"
          />
        )}
      </div>

      {isPopupOpen && (
        <PopupSurface
          {...popupProps}
          aria-label={ariaLabel ?? messages.datePicker.select}
          className="text-xs [&_.rdp-month_caption]:text-xs [&_.rdp-month_caption]:font-semibold [&_.rdp-weekday]:text-micro [&_.rdp-weekday]:font-medium [&_.rdp-day]:text-xs [&_.rdp-selected]:text-xs"
          style={
            {
              top: popupPosition?.top ?? 0,
              left: popupPosition?.left ?? 0,
              ...(popupPosition
                ? {
                    maxHeight: popupPosition.maxHeight,
                    maxWidth: popupPosition.maxWidth,
                  }
                : {}),
              visibility: popupPosition ? 'visible' : 'hidden',
              '--rdp-day-height': '28px',
              '--rdp-day-width': '28px',
              '--rdp-day_button-height': '28px',
              '--rdp-day_button-width': '28px',
              '--rdp-nav-height': '28px',
              '--rdp-nav_button-height': '28px',
              '--rdp-nav_button-width': '28px',
              '--rdp-accent-color': 'var(--color-primary)',
              '--rdp-accent-background-color': 'var(--color-primary-light)',
            } as CSSProperties
          }
          data-placement={popupPosition?.placement}
        >
          <DayPicker
            mode="single"
            selected={selected}
            onSelect={handleSelect}
            defaultMonth={selected}
            startMonth={startDate}
            endMonth={endDate}
            classNames={RDP_CLASS_NAMES}
            locale={resolveDayPickerLocale(locale)}
            weekStartsOn={weekStartsOn}
            components={{
              Chevron: ({ orientation }) =>
                orientation === 'left' ? (
                  <ChevronLeft className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                ),
            }}
            disabled={[
              ...(startDate ? [{ before: startDate }] : []),
              ...(endDate ? [{ after: endDate }] : []),
            ]}
          />
        </PopupSurface>
      )}
    </FormField>
  );
}
