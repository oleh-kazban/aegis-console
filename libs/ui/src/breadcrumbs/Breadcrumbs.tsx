import {
  type AnchorHTMLAttributes,
  cloneElement,
  Fragment,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type Ref,
  useState,
} from 'react';

import { ChevronRight, MoreHorizontal } from 'lucide-react';

import { Button } from '../button/Button';
import { useMergedRef } from '../hooks';
import { useUiMessages } from '../messages';

import {
  type BreadcrumbEllipsisProps,
  type BreadcrumbItemData,
  type BreadcrumbItemProps,
  type BreadcrumbLinkProps,
  type BreadcrumbListProps,
  type BreadcrumbPageProps,
  type BreadcrumbSeparatorProps,
  type BreadcrumbsProps,
} from './Breadcrumbs.types';

/* --------------------------------------------------------------------------
   COMPOUND SUBCOMPONENTS
   -------------------------------------------------------------------------- */

export function BreadcrumbList({ ref, children, className = '', ...props }: BreadcrumbListProps) {
  return (
    <ol
      ref={ref}
      className={`flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-text-secondary)] font-sans ${className}`.trim()}
      {...props}
    >
      {children}
    </ol>
  );
}

export function BreadcrumbItem({ ref, children, className = '', ...props }: BreadcrumbItemProps) {
  return (
    <li ref={ref} className={`inline-flex items-center gap-1.5 ${className}`.trim()} {...props}>
      {children}
    </li>
  );
}

export function BreadcrumbLink({
  ref,
  href,
  icon,
  onClick,
  asChild = false,
  children,
  className = '',
  ...props
}: BreadcrumbLinkProps) {
  const baseClasses =
    `hover:text-[var(--color-text-main)] transition-colors inline-flex items-center gap-1.5 font-medium focus-visible:focus-ring rounded ${className}`.trim();
  const childRef = isValidElement(children)
    ? (children.props as { ref?: Ref<HTMLAnchorElement> }).ref
    : undefined;
  const mergedRef = useMergedRef(ref, childRef);

  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<
      AnchorHTMLAttributes<HTMLAnchorElement> & {
        ref?: Ref<HTMLAnchorElement>;
        onClick?: (event: MouseEvent<HTMLElement>) => void;
      }
    >;
    return cloneElement(child, {
      ...props,
      ...(href === undefined ? {} : { href }),
      ref: mergedRef,
      onClick: (event: MouseEvent<HTMLElement>) => {
        onClick?.(event);
        child.props.onClick?.(event);
      },
      className: `${baseClasses} ${child.props.className ?? ''}`.trim(),
    });
  }

  const content = (
    <>
      {icon && <span className="shrink-0 text-current">{icon}</span>}
      {children}
    </>
  );

  if (href) {
    return (
      <a ref={ref} href={href} onClick={onClick} className={baseClasses} {...props}>
        {content}
      </a>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={baseClasses}
        id={props.id}
        title={props.title}
        aria-label={props['aria-label']}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      id={props.id}
      title={props.title}
      aria-label={props['aria-label']}
      className={baseClasses}
    >
      {content}
    </span>
  );
}

export function BreadcrumbPage({
  ref,
  icon,
  children,
  className = '',
  ...props
}: BreadcrumbPageProps) {
  return (
    <span
      ref={ref}
      aria-current="page"
      className={`font-semibold text-[var(--color-text-main)] inline-flex items-center gap-1.5 ${className}`.trim()}
      {...props}
    >
      {icon && <span className="shrink-0 text-current">{icon}</span>}
      {children}
    </span>
  );
}

export function BreadcrumbSeparator({
  ref,
  children,
  className = '',
  ...props
}: BreadcrumbSeparatorProps) {
  return (
    <li
      ref={ref}
      role="presentation"
      aria-hidden="true"
      className={`text-[var(--color-text-muted)] select-none shrink-0 inline-flex items-center ${className}`.trim()}
      {...props}
    >
      {children ?? <ChevronRight className="w-3.5 h-3.5" />}
    </li>
  );
}

export function BreadcrumbEllipsis({
  ref,
  className = '',
  onClick,
  ...props
}: BreadcrumbEllipsisProps) {
  const messages = useUiMessages();
  return (
    <Button
      aria-label={messages.breadcrumbs.showMore}
      {...props}
      ref={ref}
      variant="ghost"
      icon={MoreHorizontal}
      onClick={onClick}
      className={`h-6! w-6! min-h-6 min-w-6 ${className}`.trim()}
    />
  );
}

/* --------------------------------------------------------------------------
   DATA-DRIVEN RENDERING HELPER
   -------------------------------------------------------------------------- */

function renderCrumbItem(item: BreadcrumbItemData, isLast: boolean) {
  const isLeaf = item.isCurrent ?? isLast;

  if (isLeaf) {
    return <BreadcrumbPage icon={item.icon}>{item.label}</BreadcrumbPage>;
  }

  return (
    <BreadcrumbLink href={item.href} icon={item.icon} onClick={item.onClick}>
      {item.label}
    </BreadcrumbLink>
  );
}

/* --------------------------------------------------------------------------
   PRIMARY BREADCRUMBS WRAPPER
   -------------------------------------------------------------------------- */

export function Breadcrumbs({
  ref,
  items,
  children,
  separator,
  maxItems,
  itemsBeforeCollapse = 1,
  itemsAfterCollapse = 2,
  'aria-label': ariaLabel,
  className = '',
  ...props
}: BreadcrumbsProps) {
  const messages = useUiMessages();
  const [isExpanded, setIsExpanded] = useState(false);

  // Data-driven mode
  if (items && items.length > 0) {
    const startCount = Math.max(1, itemsBeforeCollapse);
    const endCount = Math.max(1, itemsAfterCollapse);
    const hiddenCount = items.length - startCount - endCount;
    // Collapse only when it hides at least one item.
    const isCollapsible = maxItems !== undefined && items.length > maxItems && hiddenCount >= 1;

    const visibleItems: (
      { item: BreadcrumbItemData; index: number } | { control: 'more' | 'less' }
    )[] = items.map((item, index) => ({ item, index }));
    if (isCollapsible) {
      if (isExpanded) visibleItems.splice(startCount, 0, { control: 'less' });
      else visibleItems.splice(startCount, hiddenCount, { control: 'more' });
    }

    return (
      <nav
        ref={ref}
        aria-label={ariaLabel ?? messages.breadcrumbs.label}
        className={`w-full ${className}`.trim()}
        {...props}
      >
        <BreadcrumbList>
          {visibleItems.map((entry, i) => {
            const isLast = i === visibleItems.length - 1;

            if ('control' in entry) {
              const isMore = entry.control === 'more';
              return (
                <Fragment key="collapse-control">
                  <BreadcrumbItem>
                    <BreadcrumbEllipsis
                      {...(isMore ? {} : { 'aria-label': messages.breadcrumbs.showLess })}
                      onClick={() => setIsExpanded(isMore)}
                    />
                  </BreadcrumbItem>
                  <BreadcrumbSeparator>{separator}</BreadcrumbSeparator>
                </Fragment>
              );
            }

            return (
              <Fragment key={entry.item.id ?? entry.index}>
                <BreadcrumbItem>
                  {renderCrumbItem(entry.item, entry.index === items.length - 1)}
                </BreadcrumbItem>
                {!isLast && <BreadcrumbSeparator>{separator}</BreadcrumbSeparator>}
              </Fragment>
            );
          })}
        </BreadcrumbList>
      </nav>
    );
  }

  // Compound component mode
  return (
    <nav
      ref={ref}
      aria-label={ariaLabel ?? messages.breadcrumbs.label}
      className={`w-full ${className}`.trim()}
      {...props}
    >
      {children}
    </nav>
  );
}
