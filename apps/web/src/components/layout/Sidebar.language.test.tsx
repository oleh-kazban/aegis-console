import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FeatureFlagsProvider } from '@aegis/web/core';
import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';
import { AuthProvider } from '@aegis/web/features/auth';
import { authStorage } from '@aegis/web/features/auth/auth.storage';

import { Sidebar } from './Sidebar';

// R-STR-1 (docs-internal/product/translations.md): a language switch re-renders visible app text.
// Assumed key: shell.nav.dashboard holds the "Dashboard" navigation label.

const server = { id: '11111111-1111-4111-8111-111111111111', name: 'dayz (local)' };

vi.mock('./ServerSelector', () => ({ ServerSelector: () => <div>dayz (local)</div> }));

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => ({
      activeServer: server,
      servers: [server],
      activeServerId: server.id,
      isLoading: false,
      error: null,
      setActiveServerId: vi.fn(),
    }),
    useNavigationContext: () => ({
      scope: 'server',
      isAppliance: false,
      sections: actual.SERVER_NAVIGATION_SECTIONS,
      searchPolicy: 'preserve-server',
    }),
  };
});

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useLocation: () => ({ pathname: '/dashboard' }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ invalidate: vi.fn() }),
}));

function renderSidebar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <FeatureFlagsProvider>
          <Sidebar />
        </FeatureFlagsProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  authStorage.set({ id: 'usr-admin', username: 'admin', email: '', role: 'admin' }, false);
});

afterEach(async () => {
  await act(async () => {
    await restoreEnglish();
  });
});

describe('Sidebar language switch', () => {
  it('re-renders the Dashboard link in the new language', async () => {
    renderSidebar();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard');

    await act(async () => {
      await switchToUkrainianTestBundle({ shell: { nav: { dashboard: 'Панель керування' } } });
    });

    expect(screen.getByRole('link', { name: 'Панель керування' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
  });
});
