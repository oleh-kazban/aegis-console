import type { Ref } from 'react';

import type { Alignment } from '../hooks';

export interface DatePickerProps {
  /** Form field identifier */
  id?: string;

  /** Name for form serialization */
  name?: string;

  /** Selected date in ISO format ('YYYY-MM-DD') */
  value?: string;

  /** Minimum selectable date ('YYYY-MM-DD') */
  minDate?: string;

  /** Maximum selectable date ('YYYY-MM-DD') */
  maxDate?: string;

  /** Trigger placeholder label */
  placeholder?: string;

  /** Label displayed above the date picker trigger */
  label?: string;

  /** Validation error message; renders field in danger state and links aria-describedby */
  error?: string;

  /** BCP-47 locale for month and weekday names (de, uk, en; unknown falls back to English) */
  locale?: string;

  /** First day of the week, 0 (Sunday) to 6; overrides the locale default */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;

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

  /** Change callback with ISO date string or undefined when cleared */
  onChange: (value: string | undefined) => void;

  /** Blur event handler */
  onBlur?: () => void;

  /** React 19 native ref targeting the trigger button */
  ref?: Ref<HTMLButtonElement>;
}
