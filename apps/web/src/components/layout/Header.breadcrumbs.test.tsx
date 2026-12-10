import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeProvider } from '@aegis/web/features/theme';

import { Header } from './Header';

// AC-4: the breadcrumb never ends with an empty crumb or a trailing separator.

const mockUseActiveServer = vi.fn();
const mockLocation = { pathname: '/dashboard' };
const mockUseMatches = vi.fn();

vi.mock('@aegis/web/core', async () => {
  const actual = await vi.importActual<typeof import('@aegis/web/core')>('@aegis/web/core');
  return {
    ...actual,
    useActiveServer: () => mockUseActiveServer(),
  };
});

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    ...props
  }: {
    children: ReactNode;
    to: string;
    search?: unknown;
  }) => (
    <a href={to} data-search={JSON.stringify(search)} {...props}>
      {children}
    </a>
  ),
  useLocation: () => mockLocation,
  useMatches: () => mockUseMatches(),
}));

const renderHeader = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ThemeProvider>
        <Header />
      </ThemeProvider>
    </QueryClientProvider>,
  );

describe('Header breadcrumbs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockLocation.pathname = '/dashboard';
    mockUseMatches.mockReturnValue([{ staticData: { breadcrumb: 'Dashboard' } }]);
    mockUseActiveServer.mockReturnValue({
      activeServer: {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Chernarus Survival',
        status: 'running',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        isDefault: true,
      },
      isLoading: false,
    });
  });

  describe('breadcrumb trail on an unknown address (no route breadcrumb)', () => {
    const lastItem = () => {
      const list = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('list');
      return list.lastElementChild as HTMLElement;
    };

    beforeEach(() => {
      mockLocation.pathname = '/no/such/page';
      mockUseMatches.mockReturnValue([{ id: '__root__', staticData: {} }]);
    });

    it('ends at the server name with no empty crumb or trailing separator', () => {
      renderHeader();
      const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
      const items = within(nav).getAllByRole('listitem');
      expect(items.map(item => item.textContent)).toEqual([
        'Workspace',
        'Servers',
        'Chernarus Survival',
      ]);
      expect(lastItem()).not.toHaveAttribute('role', 'presentation');
      expect(lastItem()).toHaveTextContent('Chernarus Survival');
    });

    it('ends at "Servers" when no server is selected', () => {
      mockUseActiveServer.mockReturnValue({ activeServer: null, isLoading: false });
      renderHeader();
      const items = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole(
        'listitem',
      );
      expect(items.map(item => item.textContent)).toEqual(['Workspace', 'Servers']);
      expect(lastItem()).not.toHaveAttribute('role', 'presentation');
      expect(lastItem()).toHaveTextContent('Servers');
    });

    it('ends at the server skeleton while the server is loading', () => {
      mockUseActiveServer.mockReturnValue({ activeServer: null, isLoading: true });
      renderHeader();
      expect(lastItem()).not.toHaveAttribute('role', 'presentation');
      expect(within(lastItem()).getByTestId('breadcrumb-server-skeleton')).toBeInTheDocument();
    });
  });

  describe('breadcrumb trails with a route breadcrumb stay unchanged', () => {
    const itemTexts = () =>
      within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
        .getAllByRole('listitem')
        .map(item => item.textContent);

    it('dashboard: Workspace > Servers > server name', () => {
      renderHeader();
      expect(itemTexts()).toEqual(['Workspace', 'Servers', 'Chernarus Survival']);
      expect(
        within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText(
          'Chernarus Survival',
        ),
      ).toHaveAttribute('aria-current', 'page');
    });

    it('server subpage: Workspace > Servers > server name > page', () => {
      mockLocation.pathname = '/mods';
      mockUseMatches.mockReturnValue([{ staticData: { breadcrumb: 'Mods' } }]);
      renderHeader();
      expect(itemTexts()).toEqual(['Workspace', 'Servers', 'Chernarus Survival', 'Mods']);
    });

    it('subpage with no server selected: Workspace > Servers > page', () => {
      mockLocation.pathname = '/mods';
      mockUseMatches.mockReturnValue([{ staticData: { breadcrumb: 'Mods' } }]);
      mockUseActiveServer.mockReturnValue({ activeServer: null, isLoading: false });
      renderHeader();
      expect(itemTexts()).toEqual(['Workspace', 'Servers', 'Mods']);
    });

    it('dashboard while loading: Workspace > Servers > skeleton, no page crumb', () => {
      mockUseActiveServer.mockReturnValue({ activeServer: null, isLoading: true });
      renderHeader();
      expect(itemTexts()).toEqual(['Workspace', 'Servers', '']);
      expect(screen.getByTestId('breadcrumb-server-skeleton')).toBeInTheDocument();
    });
  });
});
