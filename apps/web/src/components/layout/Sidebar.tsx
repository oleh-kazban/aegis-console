import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from '@tanstack/react-router';
import { ArrowLeft, type LucideIcon, RadioTower, X } from 'lucide-react';

import {
  type NavigationScope,
  type NavigationSectionId,
  serverQueries,
  useActiveServer,
  useFeatureFlags,
  useLayoutStore,
  useNavigationContext,
} from '@aegis/web/core';

// Direct path: keeps the mocks of the core barrel working.
import { EDITION } from '../../core/edition';
import { hasModules, moduleMenuItems } from '../../core/modules/module-registry';
import { AuthContext } from '../../features/auth/auth.context';
// Direct path: the feature barrel also exports views that import the components barrel.
import { CreateServerModal } from '../../features/server-settings/CreateServerModal';

import { Logo } from './Logo';
import { ServerSelector } from './ServerSelector';
import { UserProfile } from './UserProfile';

/* ====================================================================
PRIMARY NAVIGATION (SIDEBAR)
Architectural Note:
- Responsive: Drawer off-canvas on mobile, fixed rail on desktop.
- Context-Aware: Single polymorphic shell driven by useNavigationContext().
- Modular: Dynamically prunes disabled subsystems based on feature flags.
==================================================================== */
interface SidebarSectionItem {
  to: string;
  /** Already translated. */
  label: string;
  icon: LucideIcon;
  requiresServer?: boolean;
}

interface SidebarSection {
  id: NavigationSectionId;
  items: SidebarSectionItem[];
}

interface SidebarContentProps {
  scope: NavigationScope;
  activeServer: { id: string; name: string } | null;
  visibleSections: SidebarSection[];
  /** Dictionary key of the reason the server pages are inert, or null when they work. */
  serverPagesBlockedReason:
    'shell.sidebar.noServerReason' | 'shell.sidebar.loadFailedReason' | null;
  linkBaseClasses: string;
  linkActiveClasses: string;
  linkInactiveClasses: string;
  onNavigate?: () => void;
  onAddServer: () => void;
}

function SidebarContent({
  scope,
  activeServer,
  visibleSections,
  serverPagesBlockedReason,
  linkBaseClasses,
  linkActiveClasses,
  linkInactiveClasses,
  onNavigate,
  onAddServer,
}: SidebarContentProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  const isServer = scope === 'server';

  const resolveItemSearch = () => {
    if (!isServer) {
      return () => ({});
    }
    if (activeServer) {
      return { serverId: activeServer.id };
    }
    return undefined;
  };
  const itemSearch = resolveItemSearch();

  return (
    <>
      {/* Navigation Sections */}
      <div className="space-y-5 flex-1">
        {/* Top Control: Node Selector (Server Scope) vs. Back to Server Button (Appliance & User Scope) */}
        {!isServer ? (
          <Link
            to="/dashboard"
            search={activeServer ? { serverId: activeServer.id } : undefined}
            onClick={onNavigate}
            aria-label={t('shell.sidebar.backToServerConsole')}
            className="group flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-main)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer select-none"
          >
            <ArrowLeft className="w-4 h-4 shrink-0 text-[var(--color-primary)] transition-transform group-hover:-translate-x-0.5" />
            <div className="flex flex-col min-w-0">
              <span className="text-micro font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
                {scope === 'user'
                  ? t('shell.sidebar.operatorScope')
                  : t('shell.sidebar.consoleScope')}
              </span>
              <span className="font-semibold text-[var(--color-text-main)] truncate text-xs">
                {activeServer ? activeServer.name : t('shell.sidebar.serverConsole')}
              </span>
            </div>
          </Link>
        ) : (
          <ServerSelector onAddServer={onAddServer} />
        )}

        {/* Navigation Sections */}
        <div className="space-y-4">
          {visibleSections.map(section => (
            <nav
              key={section.id}
              aria-label={t(`shell.navSections.${section.id}.ariaLabel`)}
              className="space-y-1"
            >
              <div className="px-3 pb-1 text-micro font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
                {t(`shell.navSections.${section.id}.title`)}
              </div>
              {section.items.map(item => {
                const Icon = item.icon;
                if (serverPagesBlockedReason && item.requiresServer) {
                  return (
                    <div
                      key={item.to}
                      aria-disabled="true"
                      aria-describedby={reasonId}
                      className={`${linkBaseClasses} text-[var(--color-text-muted)] opacity-50 cursor-not-allowed`}
                    >
                      <Icon className="w-4.25 h-4.25 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                }
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    search={itemSearch}
                    activeProps={{ className: linkActiveClasses }}
                    inactiveProps={{ className: linkInactiveClasses }}
                    className={linkBaseClasses}
                    onClick={onNavigate}
                  >
                    <Icon className="w-4.25 h-4.25 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          ))}
          {serverPagesBlockedReason && (
            <p id={reasonId} className="px-3 text-micro text-[var(--color-text-muted)]">
              {t(serverPagesBlockedReason)}
            </p>
          )}
        </div>
      </div>

      {/* Sidebar Bottom: Support Card & Admin Profile */}
      <div className="space-y-4 pt-6 mt-auto">
        <div className="p-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] space-y-2">
          <RadioTower className="w-5 h-5 text-[var(--color-primary)]" />
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[var(--color-text-main)]">
              {t('shell.sidebar.guideTitle')}
            </div>
            <p className="text-micro text-[var(--color-text-muted)] leading-relaxed">
              {t('shell.sidebar.guideText')}
            </p>
          </div>
        </div>

        <UserProfile />
      </div>
    </>
  );
}

export function Sidebar() {
  const { t, i18n } = useTranslation();
  const { isEnabled } = useFeatureFlags();
  const { isMobileSidebarOpen, closeMobileSidebar } = useLayoutStore();
  const { activeServer, isLoading, error } = useActiveServer();
  const { scope, sections } = useNavigationContext();
  const isRoot = useContext(AuthContext)?.user?.role === 'root';

  // Held here: the selector is rendered twice and the drawer can unmount under an open dialog.
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const openCreateServer = () => setIsCreateOpen(true);

  const location = useLocation();
  const pathname = location?.pathname;

  const { data: serverModules } = useQuery({
    ...serverQueries.modules(activeServer?.id ?? ''),
    enabled: hasModules() && Boolean(activeServer),
  });

  // Auto-close mobile sidebar on route change
  useEffect(() => {
    closeMobileSidebar();
  }, [pathname, closeMobileSidebar]);

  // The drawer is modal: it takes focus, keeps Tab inside, closes on Escape and gives focus back.
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const drawer = drawerRef.current;
    if (!isMobileSidebarOpen || !drawer) return;

    const opener = document.activeElement;
    const focusable = () =>
      drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]');
    drawer.querySelector('button')?.focus();

    // The drawer is hidden from `lg` up, so it must not stay open there with the trap active.
    const desktop = window.matchMedia('(min-width: 1024px)');
    const handleDesktop = () => desktop.matches && closeMobileSidebar();

    const handleKeyDown = (e: KeyboardEvent) => {
      // A modal dialog above the drawer handles its own keys.
      // Checked on the document: from such a dialog Tab can pass through `body`.
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        closeMobileSidebar();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusable();
      const [from, to] = e.shiftKey
        ? [items[0], items[items.length - 1]]
        : [items[items.length - 1], items[0]];
      if (document.activeElement === from || !drawer.contains(document.activeElement)) {
        e.preventDefault();
        to?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    desktop.addEventListener('change', handleDesktop);
    return () => {
      desktop.removeEventListener('change', handleDesktop);
      window.removeEventListener('keydown', handleKeyDown);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isMobileSidebarOpen, closeMobileSidebar]);

  const linkActiveClasses =
    'bg-[var(--color-primary-light)] text-[var(--color-primary)] font-medium';
  const linkInactiveClasses =
    'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-main)]';
  const linkBaseClasses =
    'flex items-center gap-3 px-3 py-2 rounded-lg text-xs transition-colors focus-visible:focus-ring';

  let serverPagesBlockedReason: SidebarContentProps['serverPagesBlockedReason'] = null;
  if (scope === 'server' && !activeServer && !isLoading) {
    serverPagesBlockedReason = error
      ? 'shell.sidebar.loadFailedReason'
      : 'shell.sidebar.noServerReason';
  }

  const moduleItems = scope === 'server' ? moduleMenuItems(serverModules, i18n.language) : [];
  // Core has no expansion section: only module items fill it.
  const allSections: typeof sections =
    scope === 'server' ? [...sections, { id: 'expansion', items: [] }] : sections;

  const visibleSections: SidebarSection[] = allSections.flatMap(section => {
    // A flag hides the core items of its section, not the module items.
    const coreItems =
      section.featureFlag && !isEnabled(section.featureFlag)
        ? []
        : section.items
            .filter(item => !item.featureFlag || isEnabled(item.featureFlag))
            .filter(item => item.to !== '/settings/modules' || hasModules())
            .filter(item => !item.rootOnly || isRoot)
            .map(item => ({ ...item, label: t(item.label) }));
    const items = [...coreItems, ...moduleItems.filter(item => item.section === section.id)];
    return items.length > 0 ? [{ id: section.id, items }] : [];
  });

  return (
    <>
      {/* Mobile Off-Canvas Drawer Overlay */}
      {isMobileSidebarOpen && (
        <>
          <div
            data-testid="mobile-sidebar-backdrop"
            onClick={closeMobileSidebar}
            className="fixed inset-0 bg-scrim backdrop-blur-xs z-40 lg:hidden cursor-pointer transition-opacity duration-200 starting:opacity-0"
            aria-hidden="true"
          />
          <aside
            ref={drawerRef}
            id="mobile-sidebar"
            role="dialog"
            aria-modal="true"
            aria-label={t('shell.sidebar.mobileNavigation')}
            data-testid="mobile-sidebar-drawer"
            data-scroll-lock
            // eslint-disable-next-line aegis/no-arbitrary-value -- drawer width capped by the viewport, no token form
            className="fixed inset-y-0 left-0 z-50 w-65 max-w-[85vw] bg-[var(--color-sidebar)] border-r border-[var(--color-border)] shadow-2xl lg:hidden flex flex-col p-4 select-none overflow-y-auto transition-transform duration-200 ease-out starting:-translate-x-full"
          >
            {/* Header with Logo and Close Button */}
            <div className="flex items-center justify-between px-1 py-1 mb-5">
              <Link
                to="/dashboard"
                onClick={closeMobileSidebar}
                aria-label={t('shell.sidebar.homeLink', { edition: EDITION })}
                className="flex items-center gap-2.5 cursor-pointer select-none"
              >
                <Logo className="w-7.5 h-7.75 shrink-0" animateOnHover />
                <div className="flex flex-col leading-none">
                  <span className="flex items-baseline gap-x-1 whitespace-nowrap">
                    <span className="font-semibold text-logo tracking-tight text-[var(--color-text-main)]">
                      AEGIS
                    </span>
                    <span className="text-micro font-semibold tracking-tight uppercase text-[var(--color-text-main)]">
                      {EDITION}
                    </span>
                  </span>
                  {/* eslint-disable-next-line aegis/no-arbitrary-value -- logo subtitle letter spacing, no token */}
                  <span className="text-logo-sub font-semibold tracking-[0.25em] text-[var(--color-text-muted)] mt-0.5">
                    {t('shell.sidebar.logoSubtitle')}
                  </span>
                </div>
              </Link>
              <button
                type="button"
                aria-label={t('shell.sidebar.closeNavigation')}
                onClick={closeMobileSidebar}
                className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-main)] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <SidebarContent
              scope={scope}
              activeServer={activeServer}
              visibleSections={visibleSections}
              serverPagesBlockedReason={serverPagesBlockedReason}
              linkBaseClasses={linkBaseClasses}
              linkActiveClasses={linkActiveClasses}
              linkInactiveClasses={linkInactiveClasses}
              onNavigate={closeMobileSidebar}
              onAddServer={openCreateServer}
            />
          </aside>
        </>
      )}

      {/* Desktop Persistent Sidebar Rail */}
      <aside
        id="app-sidebar"
        aria-label={t('shell.sidebar.primaryNavigation')}
        className="hidden lg:flex w-57 min-w-57 max-w-57 flex-col border-r border-[var(--color-border)] bg-[var(--color-sidebar)] h-screen sticky top-0 shrink-0 p-4 transition-colors duration-300 z-30 select-none overflow-y-auto"
      >
        <Link
          to="/dashboard"
          aria-label={t('shell.sidebar.homeLink', { edition: EDITION })}
          className="flex items-center gap-2.5 px-1 py-1 mb-5 cursor-pointer select-none"
        >
          <Logo className="w-7.5 h-7.75 shrink-0" animateOnHover />
          <div className="flex flex-col leading-none">
            <span className="flex items-baseline gap-x-1 whitespace-nowrap">
              <span className="font-semibold text-logo tracking-tight text-[var(--color-text-main)]">
                AEGIS
              </span>
              <span className="text-micro font-semibold tracking-tight uppercase text-[var(--color-text-main)]">
                {EDITION}
              </span>
            </span>
            {/* eslint-disable-next-line aegis/no-arbitrary-value -- logo subtitle letter spacing, no token */}
            <span className="text-logo-sub font-semibold tracking-[0.25em] text-[var(--color-text-muted)] mt-0.5">
              {t('shell.sidebar.logoSubtitle')}
            </span>
          </div>
        </Link>

        <SidebarContent
          scope={scope}
          activeServer={activeServer}
          visibleSections={visibleSections}
          serverPagesBlockedReason={serverPagesBlockedReason}
          linkBaseClasses={linkBaseClasses}
          linkActiveClasses={linkActiveClasses}
          linkInactiveClasses={linkInactiveClasses}
          onAddServer={openCreateServer}
        />
      </aside>

      <CreateServerModal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} />
    </>
  );
}
