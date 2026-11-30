import { type ReactNode, Suspense } from 'react';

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
  const page = [...useMatches()].reverse().find(match => match.staticData?.breadcrumb)
    ?.staticData?.breadcrumb;
  const { pathname } = useLocation();
  useDocumentTitle(page, isServerRoute(pathname));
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
