import { type MouseEvent, useId, useRef } from 'react';

import { controlSurfaceClasses } from '../form-field/control-surface.utils';
import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useMergedRef } from '../hooks';

import type { InputProps } from './Input.types';

export type { InputProps };

export function Input({
  ref,
  leftIcon: LeftIcon,
  rightAction,
  id: externalId,
  label,
  error,
  disabled = false,
  className = '',
  containerClassName = '',
  'aria-describedby': externalDescribedBy,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = externalId ?? generatedId;

  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const handleInputRef = useMergedRef(internalInputRef, ref);

  const handleContainerMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    if ((e.target as HTMLElement).closest('button, a, [role="button"]')) {
      return;
    }
    if (document.activeElement !== internalInputRef.current) {
      e.preventDefault();
      internalInputRef.current?.focus();
    }
  };

  return (
    <FormField
      id={inputId}
      label={label}
      error={error}
      disabled={disabled}
      containerClassName={containerClassName}
    >
      <div
        role="presentation"
        onMouseDown={handleContainerMouseDown}
        className={`flex items-center cursor-text h-9 px-3.5 gap-2.5 ${controlSurfaceClasses({
          error: Boolean(error),
          disabled,
          focusWithin: true,
        })}`}
      >
        {LeftIcon && (
          <LeftIcon
            aria-hidden="true"
            className={`w-4 h-4 text-[var(--color-text-muted)] shrink-0 select-none pointer-events-none ${
              disabled ? 'opacity-50' : ''
            }`}
          />
        )}

        <input
          {...props}
          ref={handleInputRef}
          id={inputId}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={getFieldDescribedBy({
            id: inputId,
            error,
            describedBy: externalDescribedBy,
          })}
          className={`w-full h-full min-w-0 self-stretch bg-transparent border-0 p-0 font-sans text-xs text-[var(--color-text-main)] placeholder:text-[var(--color-text-muted)] outline-none focus:outline-none focus:ring-0 disabled:cursor-not-allowed ${className}`.trim()}
        />

        {rightAction && <div className="shrink-0 flex items-center">{rightAction}</div>}
      </div>
    </FormField>
  );
}
