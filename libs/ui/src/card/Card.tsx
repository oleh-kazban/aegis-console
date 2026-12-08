import type { ComponentType, ReactNode, Ref } from 'react';

import type { CardContainerTag, CardHeadingLevel, CardProps } from './Card.types';

export type { CardHeadingLevel, CardProps };

export function Card<T extends CardContainerTag = 'div'>({
  ref,
  as = 'div' as T,
  title,
  subtitle,
  titleAs: TitleTag = 'h3',
  actions,
  footer,
  id,
  className = '',
  children,
}: CardProps<T>) {
  // React cannot relate a generic tag to its ref type; the public props already do.
  const Component = as as unknown as ComponentType<{
    ref?: Ref<HTMLElementTagNameMap[T]>;
    id?: string;
    className?: string;
    children?: ReactNode;
  }>;
  const hasHeader = Boolean(title || subtitle || actions);

  return (
    <Component
      ref={ref}
      id={id}
      // eslint-disable-next-line aegis/no-arbitrary-value -- transition property list, no token form
      className={`rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-card shadow-[var(--shadow-card)] transition-[color,background-color,border-color,box-shadow] duration-200 ${className}`}
    >
      {/* Header */}
      {hasHeader && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <TitleTag className="text-base font-semibold tracking-tight text-[var(--color-text-main)]">
                {title}
              </TitleTag>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 max-w-full">{actions}</div>}
        </div>
      )}

      {/* Projected Content */}
      {children != null && children !== false && children !== '' && (
        <div className={hasHeader ? 'mt-4' : ''}>{children}</div>
      )}

      {/* Footer */}
      {footer && (
        <div className="mt-4 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-text-muted)]">
          {footer}
        </div>
      )}
    </Component>
  );
}
