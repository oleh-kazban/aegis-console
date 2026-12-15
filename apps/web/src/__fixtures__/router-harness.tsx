import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

import { DEFAULT_MODULE_FLAGS, FeatureFlagsProvider, queryClient } from '@aegis/web/core';
import { AuthProvider } from '@aegis/web/features/auth';
import { authStorage } from '@aegis/web/features/auth/auth.storage';
import type { AuthContextValue } from '@aegis/web/features/auth/auth.types';
import { ThemeProvider } from '@aegis/web/features/theme';
import { createAppRouter } from '@aegis/web/router';

export const mockAdminAuth: AuthContextValue = {
  user: {
    id: 'usr-1',
    username: 'admin',
    email: 'admin@dayz.local',
    role: 'admin',
  },
  isAuthenticated: true,
  login: async () => {},
  logout: vi.fn().mockResolvedValue(undefined),
  adoptSession: () => {},
};

export const mockSetupAuth: AuthContextValue = {
  ...mockAdminAuth,
  user: { id: 'usr-setup', username: 'setup-1a2b3c4d5e6f', email: '', role: 'setup' },
};

export const mockGuestAuth: AuthContextValue = {
  user: null,
  isAuthenticated: false,
  login: async () => {},
  logout: vi.fn().mockResolvedValue(undefined),
  adoptSession: () => {},
};

export function renderRoute(
  initialPath: string,
  auth = mockAdminAuth,
  flags = DEFAULT_MODULE_FLAGS,
) {
  if (auth.user) {
    authStorage.set(auth.user, false);
  } else {
    authStorage.clear();
  }

  const history = createMemoryHistory({ initialEntries: [initialPath] });
  const router = createAppRouter(history);

  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <FeatureFlagsProvider initialFlags={flags}>
            <RouterProvider
              router={router}
              context={{
                auth,
                features: {
                  flags,
                  isEnabled: flag => Boolean(flags[flag]),
                },
              }}
            />
          </FeatureFlagsProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );

  return { ...rendered, history, router };
}
