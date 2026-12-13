import { type CSSProperties, type InvalidEvent, useEffect, useId, useMemo, useState } from 'react';

import { Clock, X } from 'lucide-react';

import { Button } from '../button/Button';
import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef, usePopup } from '../hooks';
import { useUiMessages } from '../messages';
import { PopupSurface } from '../popup/PopupSurface';

import {
  buildMinuteOptions,
  formatTime,
  HOURS_24,
  isHourSelectable,
  isTimeWithinRange,
  parseTime,
} from './time-picker.utils';
import { TimeColumn } from './TimeColumn';
import type { TimePickerProps } from './TimePicker.types';

function getCurrentFormValidationMessage(
  validation: { value: string; message: string } | null,
  value: string | undefined,
): string | undefined {
  return validation?.value === (value ?? '') ? validation.message : undefined;
}

export function TimePicker({
  ref,
  id: externalId,
  name,
  value,
  minTime,
  maxTime,
  minuteStep = 1,
  placeholder: placeholderProp,
  label,
  error,
  className = '',
  containerClassName = '',
  ariaLabel,
  requiredMessage,
  rangeMessage,
  alignment = 'start',
  disabled = false,
  required = false,
  onChange,
  onBlur,
}: TimePickerProps) {
  const messages = useUiMessages();
  const placeholder = placeholderProp ?? messages.timePicker.select;
  const generatedId = useId();
  const inputId = externalId ?? generatedId;
  const labelId = `${inputId}-label`;
  const valueId = `${inputId}-value`;
  const hoursHeadingId = `${inputId}-hours-heading`;
  const minutesHeadingId = `${inputId}-minutes-heading`;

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

  const parsedValue = useMemo(() => parseTime(value), [value]);
  const parsedMin = useMemo(() => parseTime(minTime), [minTime]);
  const parsedMax = useMemo(() => parseTime(maxTime), [maxTime]);
  const minuteOptions = useMemo(() => buildMinuteOptions(minuteStep), [minuteStep]);

  const formValidationMessage = getCurrentFormValidationMessage(formValidation, value);
  const displayedError = error ?? formValidationMessage;
  const handleTriggerRef = useMergedRef(triggerRef, ref);

  // Focus and scroll active hour/minute into view once the popup is positioned.
  useEffect(() => {
    if (!isPopupOpen || !isPositioned) {
      return;
    }
    const popup = popupRef.current;
    const selectedHour = popup?.querySelector<HTMLButtonElement>(
      '[data-time-column="hour"][aria-selected="true"]:not([disabled])',
    );
    const selectedMinute = popup?.querySelector<HTMLButtonElement>(
      '[data-time-column="minute"][aria-selected="true"]:not([disabled])',
    );
    const fallbackHour = popup?.querySelector<HTMLButtonElement>(
      '[data-time-column="hour"]:not([disabled])',
    );
    selectedMinute?.scrollIntoView({ block: 'nearest' });
    const target = selectedHour ?? fallbackHour;
    target?.scrollIntoView({ block: 'nearest' });
    target?.focus();
  }, [isPopupOpen, isPositioned, popupRef]);

  // Dismiss popup if component becomes disabled while open.
  useEffect(() => {
    if (disabled && isOpen) {
      close();
    }
  }, [disabled, isOpen, close]);

  const commitTime = (nextHours: number, nextMinutes: number) => {
    if (disabled) return;
    setFormValidation(null);
    onChange(formatTime(nextHours, nextMinutes));
  };

  const handleSelectHour = (hour: number) => {
    const preferredMinute = parsedValue?.minutes ?? minuteOptions[0] ?? 0;
    // An enabled hour always has a selectable minute, so the fallback only satisfies the type.
    const chosenMinute =
      [preferredMinute, ...minuteOptions].find(minute =>
        isTimeWithinRange(hour, minute, parsedMin, parsedMax),
      ) ?? preferredMinute;
    commitTime(hour, chosenMinute);
  };

  const activeHour = parsedValue?.hours ?? null;
  const activeMinute = parsedValue?.minutes ?? null;
  const effectiveHourForMinutes =
    activeHour ?? HOURS_24.find(h => isHourSelectable(h, minuteOptions, parsedMin, parsedMax)) ?? 0;

  // Minutes are enabled against this same hour, so an enabled one is always in range.
  const handleSelectMinute = (minute: number) => commitTime(effectiveHourForMinutes, minute);

  const handleClear = () => {
    if (disabled) return;
    setFormValidation(null);
    onChange(undefined);
    close();
    triggerRef.current?.focus();
  };

  const handleDone = () => {
    close();
    triggerRef.current?.focus();
  };

  const handleFormInvalid = (event: InvalidEvent<HTMLInputElement>) => {
    event.preventDefault();
    setFormValidation({
      value: value ?? '',
      message: event.currentTarget.validity.valueMissing
        ? (requiredMessage ?? messages.timePicker.required)
        : (rangeMessage ?? messages.timePicker.outOfRange),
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
          type="time"
          name={name}
          value={value ?? ''}
          min={minTime}
          max={maxTime}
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
          aria-label={label ? undefined : (ariaLabel ?? messages.timePicker.select)}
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
            <Clock className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
            <span
              id={valueId}
              className={`truncate ${
                parsedValue
                  ? 'font-mono tabular-nums text-[var(--color-text-main)]'
                  : 'text-[var(--color-text-muted)]'
              }`}
            >
              {parsedValue ? formatTime(parsedValue.hours, parsedValue.minutes) : placeholder}
            </span>
          </span>
        </button>

        {value && !disabled && (
          <Button
            variant="ghost"
            icon={X}
            aria-label={messages.timePicker.clear}
            onClick={e => {
              e.stopPropagation();
              handleClear();
            }}
            className="h-6! w-6! min-h-6 min-w-6 absolute right-1.5 top-1/2 -translate-y-1/2"
          />
        )}
      </div>

      {isPopupOpen && (
        <PopupSurface
          {...popupProps}
          aria-label={ariaLabel ?? messages.timePicker.select}
          className="w-44 p-2 font-sans text-xs"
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
            } as CSSProperties
          }
          data-placement={popupPosition?.placement}
        >
          <div data-time-columns className="grid grid-cols-2 divide-x divide-[var(--color-border)]">
            <TimeColumn
              kind="hour"
              heading={messages.timePicker.hours}
              headingId={hoursHeadingId}
              options={HOURS_24}
              selected={activeHour}
              isOptionDisabled={hour =>
                !isHourSelectable(hour, minuteOptions, parsedMin, parsedMax)
              }
              onSelect={handleSelectHour}
            />
            <TimeColumn
              kind="minute"
              heading={messages.timePicker.minutes}
              headingId={minutesHeadingId}
              options={minuteOptions}
              selected={activeMinute}
              isOptionDisabled={minute =>
                !isTimeWithinRange(effectiveHourForMinutes, minute, parsedMin, parsedMax)
              }
              onSelect={handleSelectMinute}
            />
          </div>

          <div className="mt-2 flex items-center justify-end border-t border-[var(--color-border)] pt-2">
            <Button variant="secondary" onClick={handleDone}>
              {messages.timePicker.done}
            </Button>
          </div>
        </PopupSurface>
      )}
    </FormField>
  );
}
