import { type ReactNode, Suspense } from 'react';
import { useTranslation } from 'react-i18next';

import { Outlet, useLocation, useMatches } from '@tanstack/react-router';

import { isServerRoute, RealtimeProvider, UnsavedChangesProvider } from '@aegis/web/core';

// Direct paths: keep the mocks of the core barrel working.
import { modulePageName } from '../../core/modules/module-registry';
import { useDocumentTitle } from '../../core/navigation/useDocumentTitle';
// Direct path: the features/steam barrel would create an import cycle (pnpm check:cycles).
import { SteamGuardProvider } from '../../features/steam/hooks/SteamGuardProvider';

import { AppShell } from './AppShell';
import { RootLoader } from './RootFallback';

export function RootLayout() {
  return (
    <Suspense fallback={<RootLoader />}>
      <Outlet />
    </Suspense>
  );
}

function RouteDocumentTitle() {
  const { t, i18n } = useTranslation();
  const pageKey = [...useMatches()].reverse().find(match => match.staticData?.breadcrumb)
    ?.staticData?.breadcrumb;
  const { pathname } = useLocation();
  const title = pageKey ? t(pageKey) : modulePageName(pathname, i18n.language);
  useDocumentTitle(title, isServerRoute(pathname));
  return null;
}

export function AuthedLayout({ children }: { children?: ReactNode }) {
  return (
    <RealtimeProvider>
      <UnsavedChangesProvider>
        {/* A page passed as children (not-found) sets its own title. */}
        {children ? null : <RouteDocumentTitle />}
        <SteamGuardProvider>
          <AppShell>{children ?? <Outlet />}</AppShell>
        </SteamGuardProvider>
      </UnsavedChangesProvider>
    </RealtimeProvider>
  );
}
