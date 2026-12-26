import { Fragment, type ReactElement, type ReactNode, useContext, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Link, useLocation, useMatches } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { Bell, HelpCircle, Menu, Settings } from 'lucide-react';

import {
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  Breadcrumbs,
  BreadcrumbSeparator,
  NotificationMenu,
} from '@aegis/ui';
import {
  acknowledgeGreeting,
  getUserGreetingNotificationId,
  i18n,
  isGreetingAcknowledged,
  useActiveServer,
  useLayoutStore,
  useNavigationContext,
  useNotificationStore,
} from '@aegis/web/core';
import { AuthContext } from '@aegis/web/features/auth';
import { FaqModal, useFaqStore } from '@aegis/web/features/faq';
import { ThemeToggleButton } from '@aegis/web/features/theme';

// Direct path: keeps the mocks of the core barrel working.
import { modulePageName } from '../../core/modules/module-registry';

import { ConnectionStatus } from './ConnectionStatus';
import { RunningTasksIndicator } from './RunningTasksIndicator';

interface Crumb {
  id: string;
  /** A router link rendered through the kit BreadcrumbLink. */
  link?: ReactElement;
  /** Plain content; the last crumb of the trail becomes the current page. */
  label?: ReactNode;
}

/** Adds the page crumb; an unknown address (404) has no label, so the trail ends before it. */
function withPage(crumbs: Crumb[], label: string | undefined): Crumb[] {
  return label ? [...crumbs, { id: 'page', label }] : crumbs;
}

interface BreadcrumbTrailProps {
  isLoading: boolean;
  isDashboard: boolean;
  activeServer: { id: string; name: string } | null;
  subpageLabel?: string;
  scope: string;
}

function getTrailCrumbs(
  { isLoading, isDashboard, activeServer, subpageLabel, scope }: BreadcrumbTrailProps,
  t: TFunction,
): Crumb[] {
  const workspace: Crumb = {
    id: 'workspace',
    link: (
      <Link to="/dashboard" search={activeServer ? { serverId: activeServer.id } : undefined}>
        {t('shell.header.workspace')}
      </Link>
    ),
  };

  if (scope === 'user') {
    return [workspace, { id: 'page', label: subpageLabel ?? t('shell.nav.profile') }];
  }

  if (scope === 'appliance') {
    const crumbs = [
      workspace,
      {
        id: 'appliance',
        link: (
          <Link to="/settings/steam" search={() => ({})}>
            {t('shell.header.applianceAdministration')}
          </Link>
        ),
      },
    ];
    return subpageLabel && subpageLabel !== t('shell.header.applianceAdministration')
      ? [...crumbs, { id: 'page', label: subpageLabel }]
      : crumbs;
  }

  if (isLoading) {
    const crumbs: Crumb[] = [
      workspace,
      {
        id: 'servers',
        link: <Link to="/dashboard">{t('shell.header.servers')}</Link>,
      },
      {
        id: 'server',
        label: (
          <span
            data-testid="breadcrumb-server-skeleton"
            className="inline-block w-28 h-3.5 bg-[var(--color-surface-subtle)] animate-pulse rounded"
          />
        ),
      },
    ];
    return withPage(crumbs, isDashboard ? undefined : subpageLabel);
  }

  if (activeServer) {
    const search = { serverId: activeServer.id };
    const servers: Crumb = {
      id: 'servers',
      link: (
        <Link to="/dashboard" search={search}>
          {t('shell.header.servers')}
        </Link>
      ),
    };
    if (isDashboard) {
      return [workspace, servers, { id: 'page', label: activeServer.name }];
    }
    const server: Crumb = {
      id: 'server',
      link: (
        <Link to="/dashboard" search={search}>
          {activeServer.name}
        </Link>
      ),
    };
    return withPage([workspace, servers, server], subpageLabel);
  }

  // When no server is selected (e.g. zero servers registered)
  if (isDashboard) {
    return [workspace, { id: 'page', label: t('shell.header.servers') }];
  }

  const servers: Crumb = {
    id: 'servers',
    link: <Link to="/dashboard">{t('shell.header.servers')}</Link>,
  };
  return withPage([workspace, servers], subpageLabel);
}

function BreadcrumbTrail(props: BreadcrumbTrailProps) {
  const { t } = useTranslation();
  const crumbs = getTrailCrumbs(props, t);
  return (
    <Breadcrumbs
      aria-label={t('shell.header.breadcrumb')}
      className="max-sm:hidden min-w-0 text-xs"
    >
      <BreadcrumbList>
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          let content = crumb.label;
          if (crumb.link) {
            content = <BreadcrumbLink asChild>{crumb.link}</BreadcrumbLink>;
          } else if (isLast) {
            content = <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>;
          }
          return (
            <Fragment key={crumb.id}>
              <BreadcrumbItem>{content}</BreadcrumbItem>
              {!isLast && <BreadcrumbSeparator />}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumbs>
  );
}

/* Workspace Top Header Bar */
export function Header() {
  const { t } = useTranslation();
  const { isMobileSidebarOpen, toggleMobileSidebar } = useLayoutStore();
  const { activeServer, isLoading } = useActiveServer();
  const { scope, isAppliance } = useNavigationContext();
  const { isOpen: isFaqOpen, toggleModal: toggleFaqModal } = useFaqStore();
  const authContext = useContext(AuthContext);
  const user = authContext?.user ?? null;
  const prevUserIdRef = useRef<string | null>(null);
  const notifications = useNotificationStore(state => state.notifications);
  const addNotification = useNotificationStore(state => state.addNotification);
  const markAsRead = useNotificationStore(state => state.markAsRead);
  const markAllAsRead = useNotificationStore(state => state.markAllAsRead);
  const dismissNotification = useNotificationStore(state => state.dismissNotification);
  const location = useLocation();
  const matches = useMatches();
  const pathname = location?.pathname ?? '/dashboard';
  const isDashboard = pathname === '/' || pathname === '/dashboard';
  const matchedBreadcrumb = [...(matches ?? [])]
    .reverse()
    .find(match => Boolean(match.staticData?.breadcrumb))?.staticData?.breadcrumb;
  let subpageLabel: string | undefined;
  if (matchedBreadcrumb) subpageLabel = t(matchedBreadcrumb);
  else if (pathname.startsWith('/settings')) subpageLabel = t('shell.header.settings');
  else subpageLabel = modulePageName(pathname, i18n.language);

  useEffect(() => {
    const previousUserId = prevUserIdRef.current;
    const currentUserId = user?.id ?? null;

    if (previousUserId && previousUserId !== currentUserId) {
      dismissNotification(getUserGreetingNotificationId(previousUserId));
    }

    prevUserIdRef.current = currentUserId;

    if (!user || isGreetingAcknowledged(user.id)) {
      return;
    }

    const displayName =
      user.displayName?.trim() || user.username.trim() || i18n.t('shell.header.operatorFallback');
    const operatorId = user.id;

    addNotification({
      id: getUserGreetingNotificationId(operatorId),
      title: i18n.t('shell.header.greeting.title', { name: displayName }),
      description: i18n.t('shell.header.greeting.description'),
      severity: 'info',
      actionLabel: i18n.t('shell.header.greeting.action'),
      onAction: item => {
        markAsRead(item.id);
        acknowledgeGreeting(operatorId);
        useFaqStore.getState().openModal('faq');
      },
    });
  }, [user, addNotification, dismissNotification, markAsRead]);

  // GUARD-02: Keyboard Shortcut Input Collision Guard
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key === '?' || (event.shiftKey && event.key === '/')) {
        const target = event.target as HTMLElement | null;
        const isInteractiveInput =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          Boolean(target?.isContentEditable) ||
          target?.getAttribute('role') === 'textbox' ||
          target?.getAttribute('role') === 'searchbox';

        if (isInteractiveInput) {
          return;
        }

        event.preventDefault();
        toggleFaqModal();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [toggleFaqModal]);

  return (
    <>
      <header className="h-16 lg:h-19 bg-[var(--color-surface)] border-b border-[var(--color-border)] px-4 sm:px-6 lg:px-8 flex items-center justify-between sticky top-0 z-20 shrink-0">
        {/* Breadcrumbs + Mobile Menu Trigger */}
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Sidebar toggle button (mobile / future desktop collapse hook) */}
          <button
            type="button"
            aria-label={t('shell.header.toggleNavigation')}
            aria-expanded={isMobileSidebarOpen}
            onClick={toggleMobileSidebar}
            className="lg:hidden p-2 rounded-lg border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] transition-colors mr-1 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>

          {/* TD-WEB-022: the trail does not fit a phone, so only the server name stays there. */}
          {scope !== 'user' && scope !== 'appliance' && activeServer && (
            <span className="sm:hidden truncate text-sm font-semibold text-[var(--color-text-main)]">
              {activeServer.name}
            </span>
          )}

          <BreadcrumbTrail
            isLoading={isLoading}
            isDashboard={isDashboard}
            activeServer={activeServer}
            subpageLabel={subpageLabel}
            scope={scope}
          />
        </div>

        {/* Header Controls: Tasks, Connection, Notifications, Appliance Settings, Theme, Help */}
        <div className="flex items-center gap-1.5 shrink-0">
          <RunningTasksIndicator />
          <ConnectionStatus />

          {/* Notification Bell */}
          <NotificationMenu
            notifications={notifications}
            onItemClick={item => {
              markAsRead(item.id);
              if (user && item.id === getUserGreetingNotificationId(user.id)) {
                acknowledgeGreeting(user.id);
              }
            }}
            onMarkAllAsRead={() => {
              if (
                user &&
                notifications.some(item => item.id === getUserGreetingNotificationId(user.id))
              ) {
                acknowledgeGreeting(user.id);
              }
              markAllAsRead();
            }}
            onDismissItem={id => {
              if (user && id === getUserGreetingNotificationId(user.id)) {
                acknowledgeGreeting(user.id);
              }
              dismissNotification(id);
            }}
            emptyText={t('shell.header.notificationsEmpty')}
            emptyDescription={t('shell.header.notificationsEmptyDescription')}
            alignment="end"
            className="border-0 bg-transparent shadow-none text-[var(--color-text-secondary)] hover:text-[var(--color-text-main)]"
            triggerIcon={<Bell className="w-4.75 h-4.75 overflow-visible" aria-hidden="true" />}
          />

          {/* Appliance Administration Gear */}
          <Link
            to="/settings/steam"
            search={() => ({})}
            aria-label={t('shell.header.applianceAdministrationLabel')}
            title={t('shell.header.applianceAdministration')}
            className={`p-2 rounded-lg transition-colors cursor-pointer ${
              isAppliance
                ? 'bg-[var(--color-primary-light)] text-[var(--color-primary)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-main)]'
            }`}
          >
            <Settings className="w-4.75 h-4.75" />
          </Link>

          <ThemeToggleButton />
          {/* Help / Docs */}
          <button
            type="button"
            aria-label={t('shell.header.help')}
            aria-expanded={isFaqOpen}
            onClick={() => toggleFaqModal()}
            className="p-2 rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-main)] transition-colors cursor-pointer"
          >
            <HelpCircle className="w-4.75 h-4.75" />
          </button>
        </div>
      </header>
      <FaqModal />
    </>
  );
}
