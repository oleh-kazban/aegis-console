import type { Ref } from 'react';

import type { Alignment } from '../hooks';

export type TimePickerMinuteStep = 1 | 5 | 10 | 15 | 30;

export interface TimePickerProps {
  /** Form field identifier */
  id?: string;

  /** Name for form serialization */
  name?: string;

  /** Selected time in 24-hour 'HH:MM' format */
  value?: string;

  /** Minimum selectable time ('HH:MM') */
  minTime?: string;

  /** Maximum selectable time ('HH:MM') */
  maxTime?: string;

  /** Minute granularity shown in the minute column */
  minuteStep?: TimePickerMinuteStep;

  /** Trigger placeholder label */
  placeholder?: string;

  /** Label displayed above the time picker trigger */
  label?: string;

  /** Validation error message; renders field in danger state and links aria-describedby */
  error?: string;

  /** Message shown when the required value is missing */
  requiredMessage?: string;

  /** Message shown when the value is outside the allowed range */
  rangeMessage?: string;

  /** Accessible name override; used only when there is no visible label */
  ariaLabel?: string;

  /** Popup alignment relative to trigger */
  alignment?: Alignment;

  /** Disables trigger and suppresses popup */
  disabled?: boolean;

  /** Enables native required-value validation within a form */
  required?: boolean;

  /** Outer wrapper styling escape hatch */
  containerClassName?: string;

  /** Styling class applied directly to the trigger button */
  className?: string;

  /** Change callback with 24-hour 'HH:MM' string or undefined when cleared */
  onChange: (value: string | undefined) => void;

  /** Blur event handler */
  onBlur?: () => void;

  /** React 19 native ref targeting the trigger button */
  ref?: Ref<HTMLButtonElement>;
}
