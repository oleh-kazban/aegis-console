import { Component, type ErrorInfo, type ReactNode, useEffect } from 'react';

import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';

import { Toaster, UiMessagesProvider } from '@aegis/ui';
import { RootErrorFallback } from '@aegis/web/components';
import { useKitMessages } from '@aegis/web/core/i18n/kit-messages';

import { AuthProvider, useAuth } from './features/auth';
import { ThemeProvider } from './features/theme';
import {
  FeatureFlagsProvider,
  queryClient,
  registerServerSettingsNavigation,
  useFeatureFlags,
} from './core';
import { router } from './router';

import './core/i18n';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Unhandled application error caught by AppErrorBoundary:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  override render() {
    if (this.state.hasError && this.state.error) {
      return <RootErrorFallback error={this.state.error} reset={this.handleReset} />;
    }
    return this.props.children;
  }
}

function InnerApp() {
  const auth = useAuth();
  const features = useFeatureFlags();

  useEffect(() => {
    void router.invalidate();
  }, [auth.isAuthenticated, auth.user]);

  useEffect(() => {
    registerServerSettingsNavigation(() => void router.navigate({ to: '/settings/server' }));
  }, []);

  return <RouterProvider router={router} context={{ auth, features }} />;
}

function KitMessagesProvider({ children }: { children: ReactNode }) {
  return <UiMessagesProvider messages={useKitMessages()}>{children}</UiMessagesProvider>;
}

export function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <KitMessagesProvider>
            <Toaster />
            <AuthProvider>
              <FeatureFlagsProvider>
                <InnerApp />
              </FeatureFlagsProvider>
            </AuthProvider>
          </KitMessagesProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
