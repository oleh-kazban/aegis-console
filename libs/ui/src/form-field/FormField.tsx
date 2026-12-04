import type { ReactNode, Ref } from 'react';

export interface FormFieldProps {
  /** Id of the control. The label points at it; the hint and error ids derive from it. */
  id: string;
  label?: string;
  hint?: string;
  /** Replaces the hint when set. */
  error?: string;
  /** Id the label points at. Defaults to `id`; `null` leaves the label unlinked. */
  labelFor?: string | null;
  /** Id set on the label element so a control can reference it with aria-labelledby. */
  labelId?: string;
  /** For a control a native label cannot focus (a contenteditable): called when the label is clicked. */
  onLabelClick?: () => void;
  required?: boolean;
  disabled?: boolean;
  /** Outer wrapper styling. */
  containerClassName?: string;
  /** Extra classes for the hint and error line. */
  messageClassName?: string;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}

// The helper lives in a utils file; FormField re-exports it for control authors.
// eslint-disable-next-line react-refresh/only-export-components
export { getFieldDescribedBy } from './field-described-by.utils';

export function FormField({
  id,
  label,
  hint,
  error,
  labelFor,
  labelId,
  onLabelClick,
  required = false,
  disabled = false,
  containerClassName = '',
  messageClassName = '',
  ref,
  children,
}: FormFieldProps) {
  return (
    <div ref={ref} className={`space-y-1.5 text-left ${containerClassName}`.trim()}>
      {label && (
        <label
          id={labelId}
          onClick={onLabelClick}
          htmlFor={labelFor === null ? undefined : (labelFor ?? id)}
          className={`block text-form-label font-medium select-none ${
            disabled
              ? 'cursor-not-allowed opacity-50 text-[var(--color-text-muted)]'
              : 'text-[var(--color-text-main)]'
          }`}
        >
          {label}
          {required && (
            <span aria-hidden="true" className="ml-0.5 text-[var(--color-status-danger)]">
              *
            </span>
          )}
        </label>
      )}

      {children}

      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className={`text-form-hint font-sans text-[var(--color-status-danger)] leading-tight ${messageClassName}`.trim()}
        >
          {error}
        </p>
      ) : (
        hint && (
          <p
            id={`${id}-hint`}
            className={`text-form-hint font-sans text-[var(--color-text-secondary)] leading-tight ${messageClassName}`.trim()}
          >
            {hint}
          </p>
        )
      )}
    </div>
  );
}
