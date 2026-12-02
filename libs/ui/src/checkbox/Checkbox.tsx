import { useEffect, useId, useRef } from 'react';

import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef } from '../hooks';

import type { CheckboxProps } from './Checkbox.types';

export type { CheckboxProps };

export function Checkbox({
  ref,
  id: externalId,
  name,
  value,
  checked,
  defaultChecked,
  indeterminate = false,
  onChange,
  onBlur,
  onFocus,
  disabled = false,
  required = false,
  autoFocus,
  tabIndex,
  label,
  description,
  error,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': externalDescribedBy,
  containerClassName = '',
  className = '',
}: CheckboxProps) {
  const generatedId = useId();
  const inputId = externalId ?? generatedId;
  const descriptionId = `${inputId}-description`;

  const internalInputRef = useRef<HTMLInputElement>(null);

  const handleInputRef = useMergedRef(internalInputRef, ref);

  useEffect(() => {
    if (autoFocus) {
      internalInputRef.current?.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    if (internalInputRef.current) {
      internalInputRef.current.indeterminate = Boolean(indeterminate);
    }
  }, [indeterminate]);

  const computedDescribedBy = getFieldDescribedBy({
    id: inputId,
    error,
    describedBy: [externalDescribedBy, description ? descriptionId : null]
      .filter(Boolean)
      .join(' '),
  });

  return (
    <FormField
      id={inputId}
      error={error}
      containerClassName={containerClassName}
      messageClassName="pl-6.5"
    >
      <div className={`flex gap-2.5 ${description ? 'items-start' : 'items-center'}`}>
        <label
          htmlFor={inputId}
          className={`inline-flex size-6 shrink-0 items-center justify-center ${
            description ? '-mx-1 -mb-1 -mt-0.5' : '-m-1'
          } ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
        >
          <input
            ref={handleInputRef}
            id={inputId}
            name={name}
            type="checkbox"
            value={value}
            checked={checked}
            defaultChecked={defaultChecked}
            onChange={onChange}
            onBlur={onBlur}
            onFocus={onFocus}
            disabled={disabled}
            required={required}
            tabIndex={tabIndex}
            aria-checked={indeterminate ? 'mixed' : undefined}
            aria-invalid={Boolean(error)}
            aria-describedby={computedDescribedBy}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            className={`w-4 h-4 rounded border border-[var(--color-border)] text-[var(--color-primary)] accent-[var(--color-primary)] focus:ring-0 focus-visible:focus-ring shrink-0 transition-opacity ${
              disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
            } ${className}`}
          />
        </label>
        {label && (
          <label
            htmlFor={inputId}
            className={`text-form-label font-medium select-none ${
              disabled
                ? 'cursor-not-allowed opacity-50 text-[var(--color-text-muted)]'
                : 'cursor-pointer text-[var(--color-text-main)]'
            } ${description ? 'leading-tight' : 'leading-none'}`}
          >
            {label}
            {description && (
              <span
                id={descriptionId}
                className="block text-form-hint text-[var(--color-text-secondary)] mt-0.5 leading-normal"
              >
                {description}
              </span>
            )}
          </label>
        )}
      </div>
    </FormField>
  );
}
