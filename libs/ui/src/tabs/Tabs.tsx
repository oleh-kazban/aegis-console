import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useMergedRef } from '../hooks';

import { useTabIndicator } from './TabIndicator';
import type {
  TabContentProps,
  TabItem,
  TabListProps,
  TabsProps,
  TabTriggerProps,
} from './Tabs.types';
import { TabsContext, useTabsContext } from './TabsContext';

/* --------------------------------------------------------------------------
   COUNT BADGE SUBCOMPONENT
   -------------------------------------------------------------------------- */

function getBadgeClasses(variant: 'segmented' | 'underline', isActive: boolean): string {
  if (isActive) {
    return 'bg-[var(--color-primary)]/10 text-[var(--color-primary)]';
  }
  if (variant === 'segmented') {
    return 'bg-[var(--color-surface)] text-[var(--color-text-muted)]';
  }
  return 'bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]';
}

function getTriggerVariantStyles(variant: 'segmented' | 'underline', isActive: boolean): string {
  if (variant === 'segmented') {
    return isActive
      ? 'text-[var(--color-text-main)] font-semibold border border-transparent'
      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-main)] hover:bg-[var(--color-surface)]/50 border border-transparent';
  }
  return isActive
    ? 'text-[var(--color-primary)] font-semibold border-b-2 border-transparent -mb-px'
    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-main)] border-b-2 border-transparent hover:border-[var(--color-border)] -mb-px';
}

function TabCountBadge({
  count,
  isActive,
  variant,
}: {
  count: number | string;
  isActive: boolean;
  variant: 'segmented' | 'underline';
}) {
  const badgeClasses = getBadgeClasses(variant, isActive);

  return (
    <>
      <span className="sr-only"> </span>
      <span
        className={`inline-flex items-center justify-center px-1.5 py-0.5 text-caption font-mono leading-none rounded-full transition-colors ${badgeClasses}`}
      >
        {count}
      </span>
    </>
  );
}

/* --------------------------------------------------------------------------
   TAB TRIGGER
   -------------------------------------------------------------------------- */

export function TabTrigger({
  ref,
  value,
  children,
  icon,
  count,
  disabled = false,
  className = '',
}: TabTriggerProps) {
  const { activeValue, setActiveValue, variant, fullWidth, baseId, mountedPanels, claimDefault } =
    useTabsContext();

  useLayoutEffect(() => {
    if (!disabled) claimDefault(value);
  }, [disabled, value, claimDefault]);

  const internalButtonRef = useRef<HTMLButtonElement | null>(null);
  const isActive = activeValue === value;
  const tabId = `${baseId}-tab-${value}`;
  const panelId = `${baseId}-panel-${value}`;

  // Skip the first run so a Tabs below the fold does not scroll the page on mount.
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current && isActive) {
      internalButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    mounted.current = true;
  }, [isActive]);

  const handleRef = useMergedRef(internalButtonRef, ref);

  const handleClick = () => {
    if (disabled) return;
    setActiveValue(value);
  };

  // Base styling per variant
  const variantStyles = getTriggerVariantStyles(variant, isActive);

  const sizeStyles =
    variant === 'segmented'
      ? 'h-7.5 px-3 rounded-lg focus-visible:focus-inset-ring'
      : 'px-1.5 py-3 focus-visible:focus-inset-ring';

  return (
    <button
      ref={handleRef}
      id={tabId}
      type="button"
      role="tab"
      data-tab-value={value}
      aria-selected={isActive}
      aria-controls={mountedPanels.has(value) ? panelId : undefined}
      tabIndex={isActive ? 0 : -1}
      disabled={disabled}
      onClick={handleClick}
      // `relative` paints the label above the sliding highlight.
      className={`relative inline-flex items-center justify-center gap-2 text-xs font-sans whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${sizeStyles} ${variantStyles} ${
        fullWidth ? 'flex-1' : ''
      } ${className}`.trim()}
    >
      {icon && <span className="shrink-0 text-current">{icon}</span>}
      <span className="truncate">{children}</span>
      {count !== undefined && <TabCountBadge count={count} isActive={isActive} variant={variant} />}
    </button>
  );
}

/* --------------------------------------------------------------------------
   TAB LIST
   -------------------------------------------------------------------------- */

function getTabListBaseStyles(variant: 'segmented' | 'underline', bordered: boolean): string {
  if (variant === 'segmented') {
    // eslint-disable-next-line aegis/no-arbitrary-value -- scrollbar-width has no Tailwind utility
    return 'inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden items-center gap-1 p-0.5 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border)] shadow-xs';
  }
  const borderClass = bordered ? 'border-b border-[var(--color-border)]' : '';
  // eslint-disable-next-line aegis/no-arbitrary-value -- scrollbar-width has no Tailwind utility
  return `flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden items-center gap-6 -mb-px ${borderClass}`.trim();
}

function getNextTabIndex(key: string, current: number, count: number): number | null {
  if (key === 'ArrowRight') return (current + 1) % count;
  if (key === 'ArrowLeft') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

export function TabList({
  ref,
  'aria-label': ariaLabel,
  children,
  bordered = true,
  className = '',
}: TabListProps) {
  const { variant, fullWidth, setActiveValue } = useTabsContext();
  const listRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useMergedRef(listRef, ref);
  const indicator = useTabIndicator(listRef, variant);

  // Arrow order is the DOM order, read at key time, so late-mounted tabs land in place.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ).filter(tab => !tab.disabled);
    const current = tabs.findIndex(tab => tab === document.activeElement);
    if (current === -1) return;

    const next = getNextTabIndex(event.key, current, tabs.length);
    if (next === null) return;

    event.preventDefault();
    const target = tabs[next];
    target.focus();
    if (target.dataset.tabValue !== undefined) setActiveValue(target.dataset.tabValue);
  };

  const baseContainerStyles = getTabListBaseStyles(variant, bordered);
  const widthStyle = fullWidth ? 'w-full' : '';
  const containerStyles = `${baseContainerStyles} ${widthStyle}`.trim();

  return (
    <div
      ref={handleRef}
      role="tablist"
      tabIndex={-1}
      aria-orientation="horizontal"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={`relative ${containerStyles} ${className}`.trim()}
    >
      {indicator}
      {children}
    </div>
  );
}

/* --------------------------------------------------------------------------
   TAB CONTENT (PANEL)
   -------------------------------------------------------------------------- */

export function TabContent({
  ref,
  value,
  children,
  className = '',
  forceMount = false,
}: TabContentProps) {
  const { activeValue, baseId, registerPanel } = useTabsContext();
  const isActive = activeValue === value;
  const tabId = `${baseId}-tab-${value}`;
  const panelId = `${baseId}-panel-${value}`;
  const isRendered = isActive || forceMount;

  useEffect(() => {
    if (!isRendered) return undefined;
    return registerPanel(value);
  }, [isRendered, registerPanel, value]);

  if (!isRendered) {
    return null;
  }

  return (
    <div
      ref={ref}
      id={panelId}
      role="tabpanel"
      aria-labelledby={tabId}
      tabIndex={0}
      hidden={!isActive}
      className={`focus-visible:focus-ring rounded-lg ${className}`.trim()}
    >
      {children}
    </div>
  );
}

/* --------------------------------------------------------------------------
   PRIMARY TABS WRAPPER
   -------------------------------------------------------------------------- */

export function Tabs({
  ref,
  value,
  defaultValue,
  onChange,
  variant = 'segmented',
  items,
  children,
  fullWidth = false,
  'aria-label': ariaLabel,
  containerClassName = '',
}: TabsProps) {
  const generatedId = useId();
  const isControlled = value !== undefined;

  const initialValue = defaultValue ?? items?.find(item => !item.disabled)?.id ?? '';
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(initialValue);
  const activeValue = isControlled ? value : uncontrolledValue;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useMergedRef(containerRef, ref);
  const [mountedPanels, setMountedPanels] = useState<ReadonlySet<string>>(() => new Set());

  // Compound API without defaultValue: the first enabled trigger to mount becomes active.
  const claimDefault = useCallback(
    (claimed: string) => setUncontrolledValue(prev => (prev === '' ? claimed : prev)),
    [],
  );

  const setActiveValue = useCallback(
    (nextValue: string) => {
      if (!isControlled) {
        setUncontrolledValue(nextValue);
      }
      onChange?.(nextValue);
    },
    [isControlled, onChange],
  );

  const registerPanel = useCallback((panelValue: string) => {
    setMountedPanels(prev => new Set(prev).add(panelValue));
    return () =>
      setMountedPanels(prev => {
        const next = new Set(prev);
        next.delete(panelValue);
        return next;
      });
  }, []);

  const contextValue = useMemo(
    () => ({
      activeValue,
      setActiveValue,
      variant,
      fullWidth,
      baseId: generatedId,
      mountedPanels,
      registerPanel,
      claimDefault,
    }),
    [
      activeValue,
      setActiveValue,
      variant,
      fullWidth,
      generatedId,
      mountedPanels,
      registerPanel,
      claimDefault,
    ],
  );

  return (
    <TabsContext.Provider value={contextValue}>
      <div ref={handleRef} className={`space-y-4 ${containerClassName}`.trim()}>
        {items && items.length > 0 ? (
          <TabList aria-label={ariaLabel}>
            {items.map((item: TabItem) => (
              <TabTrigger
                key={item.id}
                value={item.id}
                icon={item.icon}
                count={item.count}
                disabled={item.disabled}
              >
                {item.label}
              </TabTrigger>
            ))}
          </TabList>
        ) : null}
        {children}
      </div>
    </TabsContext.Provider>
  );
}
