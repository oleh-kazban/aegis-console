import type { ReactNode } from 'react';

import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FeatureFlagsProvider, queryClient, useNotificationStore } from '@aegis/web/core';
import { AuthProvider } from '@aegis/web/features/auth';
import { ThemeProvider } from '@aegis/web/features/theme';

import {
  challenge,
  createBus,
  guardWrapper,
} from '../../features/steam/hooks/__fixtures__/steam-guard-harness';

import { AppShell } from './AppShell';

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    activeProps,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    inactiveProps,
    ...props
  }: {
    children: ReactNode;
    to: string;
    activeProps?: unknown;
    inactiveProps?: unknown;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/dashboard' }),
  useMatches: () => [{ staticData: { breadcrumb: 'Dashboard' } }],
  useRouter: () => ({
    invalidate: vi.fn(),
  }),
}));

describe('AppShell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotificationStore.setState({ notifications: [] });
  });

  it('renders Sidebar, Header, and page content within the layout frame', () => {
    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <FeatureFlagsProvider>
              <AppShell>
                <div data-testid="dashboard-content">Dashboard View</div>
              </AppShell>
            </FeatureFlagsProvider>
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('complementary', { name: 'Primary Navigation' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-content')).toBeInTheDocument();
  });

  it('shows the Steam Guard notice under the header and above the page content (AC-1)', () => {
    const bus = createBus();
    const Wrapper = guardWrapper(bus, queryClient);
    render(
      <Wrapper>
        <ThemeProvider>
          <AuthProvider>
            <FeatureFlagsProvider>
              <AppShell>
                <div data-testid="dashboard-content">Dashboard View</div>
              </AppShell>
            </FeatureFlagsProvider>
          </AuthProvider>
        </ThemeProvider>
      </Wrapper>,
    );
    expect(screen.queryByText('Steam Guard Verification')).not.toBeInTheDocument();

    bus.emit('steam.auth.challenge', challenge());

    const notice = screen.getByText('Steam Guard Verification');
    const content = screen.getByTestId('dashboard-content');
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(
      breadcrumb.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(notice.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the faint brand mark behind every page, hidden from assistive technology', () => {
    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <FeatureFlagsProvider>
              <AppShell>
                <div>Page</div>
              </AppShell>
            </FeatureFlagsProvider>
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    const mark = screen.getByTestId('background-mark');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark.getAttribute('class')).toContain('pointer-events-none');
  });
});
