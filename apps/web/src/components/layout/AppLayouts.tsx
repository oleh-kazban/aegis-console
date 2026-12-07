import { type ReactNode, Suspense } from 'react';
import { useTranslation } from 'react-i18next';

import { Outlet, useLocation, useMatches } from '@tanstack/react-router';

import { isServerRoute, RealtimeProvider, UnsavedChangesProvider } from '@aegis/web/core';

import { useDocumentTitle } from '../../core/navigation/useDocumentTitle';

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
  const { t } = useTranslation();
  const pageKey = [...useMatches()].reverse().find(match => match.staticData?.breadcrumb)
    ?.staticData?.breadcrumb;
  const { pathname } = useLocation();
  useDocumentTitle(pageKey ? t(pageKey) : undefined, isServerRoute(pathname));
  return null;
}

export function AuthedLayout({ children }: { children?: ReactNode }) {
  return (
    <RealtimeProvider>
      <UnsavedChangesProvider>
        {/* A page passed as children (not-found) sets its own title. */}
        {children ? null : <RouteDocumentTitle />}
        <AppShell>{children ?? <Outlet />}</AppShell>
      </UnsavedChangesProvider>
    </RealtimeProvider>
  );
}
