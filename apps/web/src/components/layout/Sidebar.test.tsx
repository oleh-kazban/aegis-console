import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPLIANCE_NAVIGATION_SECTIONS,
  FeatureFlagsProvider,
  i18n,
  SERVER_NAVIGATION_SECTIONS,
  useLayoutStore,
  USER_NAVIGATION_SECTIONS,
} from '@aegis/web/core';
import { AuthProvider } from '@aegis/web/features/auth';
import { authStorage } from '@aegis/web/features/auth/auth.storage';
import type { AuthUser } from '@aegis/web/features/auth/auth.types';

import { Sidebar } from './Sidebar';

const edition = vi.hoisted(() => ({ name: 'CE' }));

// A getter, so that one test can show what a build with another name renders.
vi.mock('../../core/edition', () => ({
  get EDITION() {
    return edition.name;
  },
  get PRODUCT_NAME() {
    return `Aegis ${edition.name}`;
  },
}));

const mockLocation = { pathname: '/dashboard' };

const mockActiveServer = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'dayz (local)',
};

const mockUseActiveServer = vi.fn();
const mockUseNavigationContext = vi.fn();

// Never the real build list: these specs use the fixture modules.
vi.mock('../../modules.generated', async () => ({
  modules: (await import('../../core/modules/__fixtures__/fake-modules')).fakeModules,
}));

vi.mock('./ServerSelector', () => ({
  ServerSelector: () => <div>dayz (local)</div>,
}));

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => mockUseActiveServer(),
    useNavigationContext: () => mockUseNavigationContext(),
  };
});

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    activeProps,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    inactiveProps,
    ...props
  }: {
    children: ReactNode;
    to: string;
    search?: unknown;
    activeProps?: unknown;
    inactiveProps?: unknown;
  }) => {
    const resolvedSearch = typeof search === 'function' ? search({}) : search;
    return (
      <a
        href={to}
        data-search={resolvedSearch !== undefined ? JSON.stringify(resolvedSearch) : undefined}
        {...props}
      >
        {children}
      </a>
    );
  },
  useLocation: () => mockLocation,
  useNavigate: () => vi.fn(),
  useRouter: () => ({
    invalidate: vi.fn(),
  }),
}));

const adminUser: AuthUser = {
  id: 'usr-admin',
  username: 'admin',
  email: 'admin@dayz.local',
  role: 'admin',
};

function renderSidebar(initialFlags?: Parameters<typeof FeatureFlagsProvider>[0]['initialFlags']) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <FeatureFlagsProvider initialFlags={initialFlags}>
          <Sidebar />
        </FeatureFlagsProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Sidebar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLayoutStore.setState({ isMobileSidebarOpen: false });
    document.body.style.overflow = '';
    mockLocation.pathname = '/dashboard';
    authStorage.set(adminUser, false);

    mockUseActiveServer.mockReturnValue({
      activeServer: mockActiveServer,
      servers: [mockActiveServer],
      activeServerId: mockActiveServer.id,
      isLoading: false,
      error: null,
      setActiveServerId: vi.fn(),
    });

    mockUseNavigationContext.mockReturnValue({
      scope: 'server',
      isAppliance: false,
      sections: SERVER_NAVIGATION_SECTIONS,
      searchPolicy: 'preserve-server',
    });
  });

  describe('Server Scope Rendering', () => {
    afterEach(async () => {
      await i18n.changeLanguage('en-US');
    });

    it('renders ServerSelector, server sections, and links with server search params', () => {
      renderSidebar();

      expect(screen.getByRole('complementary', { name: 'Primary Navigation' })).toBeInTheDocument();
      expect(screen.getByText('AEGIS')).toBeInTheDocument();
      expect(screen.getByText('CONSOLE')).toBeInTheDocument();
      expect(screen.getByText('dayz (local)')).toBeInTheDocument();

      // Server Sections
      expect(screen.getByText('Overview')).toBeInTheDocument();
      expect(screen.getByText('Operations')).toBeInTheDocument();
      expect(screen.getByText('Observability')).toBeInTheDocument();
      // The World section holds module items only, and none are loaded here.
      expect(screen.queryByText('World')).not.toBeInTheDocument();
      expect(screen.getByText('Configuration')).toBeInTheDocument();

      // Appliance Sections should NOT be in server scope
      expect(screen.queryByText('Infrastructure')).not.toBeInTheDocument();
      expect(screen.queryByText('Appliance')).not.toBeInTheDocument();

      // Verify links and serverId search preservation
      const dashboardLink = screen.getByRole('link', { name: /^dashboard$/i });
      expect(dashboardLink).toHaveAttribute('href', '/dashboard');
      expect(dashboardLink).toHaveAttribute(
        'data-search',
        JSON.stringify({ serverId: mockActiveServer.id }),
      );

      expect(screen.getByRole('link', { name: /players/i })).toHaveAttribute('href', '/players');
      expect(screen.getByRole('link', { name: /mods/i })).toHaveAttribute('href', '/mods');
      expect(screen.getByRole('link', { name: /maintenance/i })).toHaveAttribute(
        'href',
        '/maintenance',
      );
      expect(screen.getByRole('link', { name: /server logs/i })).toHaveAttribute(
        'href',
        '/logs/rpt',
      );
      expect(screen.getByRole('link', { name: /server settings/i })).toHaveAttribute(
        'href',
        '/settings/server',
      );
    });

    it.each([
      [
        'en-US',
        [
          'Dashboard',
          'Players',
          'Mods',
          'Maintenance',
          'Server logs',
          'Server settings',
          'Backups',
          'Modules',
        ],
      ],
      [
        'uk-UA',
        [
          'Панель керування',
          'Гравці',
          'Моди',
          'Обслуговування',
          'Журнали сервера',
          'Налаштування',
          'Резервні копії',
          'Модулі',
        ],
      ],
    ])(
      'lists exactly the core server pages in the rail and the drawer (%s)',
      async (language, names) => {
        await i18n.changeLanguage(language);
        const { container } = renderSidebar();
        act(() => useLayoutStore.getState().openMobileSidebar());

        for (const id of ['#app-sidebar', '#mobile-sidebar']) {
          // Section by section, so the brand header and the account card stay out.
          const items = within(container.querySelector(id) as HTMLElement)
            .getAllByRole('navigation')
            .flatMap(nav => within(nav).queryAllByRole('link'));
          expect(items.map(item => item.textContent)).toEqual(names);
        }
      },
    );

    it('shows server pages as disabled non-links with one shared reason when no server is registered', () => {
      mockUseActiveServer.mockReturnValue({
        activeServer: null,
        servers: [],
        activeServerId: null,
        isLoading: false,
        error: null,
        setActiveServerId: vi.fn(),
      });
      renderSidebar();

      expect(screen.queryByRole('link', { name: /players/i })).not.toBeInTheDocument();
      const reason = screen.getByText('Register a server to use these pages');
      const players = screen.getByText('Players').closest('[aria-disabled="true"]');
      expect(players).not.toBeNull();
      expect(players).toHaveAttribute('aria-describedby', reason.id);
      expect(screen.getByRole('link', { name: /server settings/i })).toBeInTheDocument();
    });

    it('prunes mods when its flag is disabled', () => {
      renderSidebar({ modsManager: false });

      expect(screen.queryByRole('link', { name: /mods/i })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: /server settings/i })).toBeInTheDocument();
    });
  });

  describe('Server pages without an active server', () => {
    const NO_SERVER_REASON = 'Register a server to use these pages';
    const LOAD_FAILED_REASON = 'Servers could not be loaded, so these pages are unavailable';
    const DISABLED_LABELS = ['Players', 'Mods', 'Maintenance', 'Server logs', 'Backups', 'Modules'];

    function mockServerState(state: {
      activeServer?: typeof mockActiveServer | null;
      isLoading?: boolean;
      error?: Error | null;
    }) {
      const activeServer = state.activeServer ?? null;
      mockUseActiveServer.mockReturnValue({
        activeServer,
        servers: activeServer ? [activeServer] : [],
        activeServerId: activeServer?.id ?? null,
        isLoading: state.isLoading ?? false,
        error: state.error ?? null,
        setActiveServerId: vi.fn(),
      });
    }

    function expectEveryServerItemIsALink() {
      for (const label of DISABLED_LABELS) {
        expect(screen.getByRole('link', { name: new RegExp(`^${label}$`, 'i') })).toBeVisible();
      }
      expect(document.querySelector('[aria-disabled="true"]')).toBeNull();
      expect(screen.queryByText(NO_SERVER_REASON)).not.toBeInTheDocument();
      expect(screen.queryByText(LOAD_FAILED_REASON)).not.toBeInTheDocument();
    }

    it('disables all six server pages and points them at one shared reason', () => {
      mockServerState({});
      renderSidebar();

      const reasons = screen.getAllByText(NO_SERVER_REASON);
      expect(reasons).toHaveLength(1);
      for (const label of DISABLED_LABELS) {
        expect(screen.queryByRole('link', { name: new RegExp(`^${label}$`, 'i') })).toBeNull();
        const item = screen.getByText(label).closest('[aria-disabled="true"]');
        expect(item).not.toBeNull();
        expect(item).toHaveAttribute('aria-describedby', reasons[0].id);
        expect(item?.tagName).not.toBe('A');
      }
      expect(reasons[0].id).not.toBe('');
      expect(document.querySelectorAll('[aria-disabled="true"]')).toHaveLength(6);
    });

    it('keeps Server settings and Dashboard as links with no server', () => {
      mockServerState({});
      renderSidebar();

      expect(screen.getByRole('link', { name: /server settings/i })).toHaveAttribute(
        'href',
        '/settings/server',
      );
      expect(screen.getByRole('link', { name: /^dashboard$/i })).toHaveAttribute(
        'href',
        '/dashboard',
      );
    });

    it('says the servers could not be loaded when the list failed and there is no server', () => {
      mockServerState({ error: new Error('network down') });
      renderSidebar();

      expect(screen.getAllByText(LOAD_FAILED_REASON)).toHaveLength(1);
      expect(screen.queryByText(NO_SERVER_REASON)).not.toBeInTheDocument();
      const players = screen.getByText('Players').closest('[aria-disabled="true"]');
      expect(players).toHaveAttribute('aria-describedby', screen.getByText(LOAD_FAILED_REASON).id);
      expect(screen.queryByRole('link', { name: /^players$/i })).toBeNull();
    });

    it('keeps every item a link while the servers are loading', () => {
      mockServerState({ isLoading: true });
      renderSidebar();

      expectEveryServerItemIsALink();
    });

    it('keeps every item a link when an active server exists', () => {
      mockServerState({ activeServer: mockActiveServer });
      renderSidebar();

      expectEveryServerItemIsALink();
    });

    it('keeps every item a link when an active server exists but a refetch failed', () => {
      mockServerState({ activeServer: mockActiveServer, error: new Error('refetch failed') });
      renderSidebar();

      expectEveryServerItemIsALink();
    });

    it('keeps appliance settings usable with no server and shows no reason line', () => {
      mockServerState({});
      mockUseNavigationContext.mockReturnValue({
        scope: 'appliance',
        isAppliance: true,
        sections: APPLIANCE_NAVIGATION_SECTIONS,
        searchPolicy: 'clear-all',
      });
      renderSidebar();

      expect(screen.getByRole('link', { name: /appliance settings/i })).toHaveAttribute(
        'href',
        '/settings/app',
      );
      expect(document.querySelector('[aria-disabled="true"]')).toBeNull();
      expect(screen.queryByText(NO_SERVER_REASON)).not.toBeInTheDocument();
    });

    it('keeps the profile usable with no server and shows no reason line', () => {
      mockServerState({});
      mockUseNavigationContext.mockReturnValue({
        scope: 'user',
        isAppliance: false,
        isUser: true,
        sections: USER_NAVIGATION_SECTIONS,
        searchPolicy: 'clear-all',
      });
      renderSidebar();

      expect(screen.getByRole('link', { name: /operator profile/i })).toHaveAttribute(
        'href',
        '/profile',
      );
      expect(document.querySelector('[aria-disabled="true"]')).toBeNull();
      expect(screen.queryByText(NO_SERVER_REASON)).not.toBeInTheDocument();
    });
  });

  describe('Appliance Scope Rendering (Amendment 1)', () => {
    beforeEach(() => {
      mockUseNavigationContext.mockReturnValue({
        scope: 'appliance',
        isAppliance: true,
        sections: APPLIANCE_NAVIGATION_SECTIONS,
        searchPolicy: 'clear-all',
      });
      mockLocation.pathname = '/settings/steam';
    });

    it('renders back button [ ← activeServer.name ] instead of ServerSelector in appliance scope', () => {
      renderSidebar();

      // ServerSelector should NOT be present
      expect(screen.getByText('dayz (local)')).toBeInTheDocument(); // activeServer name is in back button
      const backButton = screen.getByRole('link', { name: 'Back to server console' });
      expect(backButton).toBeInTheDocument();
      expect(backButton).toHaveAttribute('href', '/dashboard');
      expect(backButton).toHaveAttribute(
        'data-search',
        JSON.stringify({ serverId: mockActiveServer.id }),
      );
      expect(within(backButton).getByText('Console Scope')).toBeInTheDocument();
      expect(within(backButton).getByText('dayz (local)')).toBeInTheDocument();
    });

    it('renders fallback label "Server Console" when activeServer is null in appliance scope', () => {
      mockUseActiveServer.mockReturnValue({
        activeServer: null,
        servers: [],
        activeServerId: null,
        isLoading: false,
        error: null,
        setActiveServerId: vi.fn(),
      });

      renderSidebar();

      const backButton = screen.getByRole('link', { name: 'Back to server console' });
      expect(backButton).toBeInTheDocument();
      expect(within(backButton).getByText('Server Console')).toBeInTheDocument();
      expect(backButton).not.toHaveAttribute('data-search');
    });

    it('shows the operators and audit log links to root (AC-2, audit AC-14)', () => {
      authStorage.set({ ...adminUser, role: 'root' }, false);
      renderSidebar();

      // Appliance Sections
      expect(screen.getByText('Infrastructure')).toBeInTheDocument();
      expect(screen.getByText('Appliance')).toBeInTheDocument();

      // Server sections should NOT be rendered
      expect(screen.queryByText('Overview')).not.toBeInTheDocument();
      expect(screen.queryByText('Operations')).not.toBeInTheDocument();
      expect(screen.queryByText('Observability')).not.toBeInTheDocument();
      expect(screen.queryByText('World')).not.toBeInTheDocument();
      expect(screen.queryByText('Configuration')).not.toBeInTheDocument();

      expect(screen.getByRole('link', { name: /console operators/i })).toHaveAttribute(
        'href',
        '/settings/operators',
      );
      const auditLink = screen.getByRole('link', { name: /audit log/i });
      expect(auditLink).toHaveAttribute('href', '/audit');
      expect(auditLink).toHaveAttribute('data-search', '{}');
    });

    it('renders the appliance navigation for an admin without the root-only link, with clean search params', () => {
      renderSidebar();

      // Appliance Sections
      expect(screen.getByText('Infrastructure')).toBeInTheDocument();
      expect(screen.getByText('Appliance')).toBeInTheDocument();

      // Server sections should NOT be rendered
      expect(screen.queryByText('Overview')).not.toBeInTheDocument();
      expect(screen.queryByText('Operations')).not.toBeInTheDocument();
      expect(screen.queryByText('Observability')).not.toBeInTheDocument();
      expect(screen.queryByText('World')).not.toBeInTheDocument();
      expect(screen.queryByText('Configuration')).not.toBeInTheDocument();

      // Links (rendered uniformly for authenticated operators)
      const steamLink = screen.getByRole('link', { name: /steam cmd & workshop/i });
      expect(steamLink).toBeInTheDocument();
      expect(steamLink).toHaveAttribute('href', '/settings/steam');
      expect(steamLink).toHaveAttribute('data-search', '{}');

      const appLink = screen.getByRole('link', { name: /appliance settings/i });
      expect(appLink).toBeInTheDocument();
      expect(appLink).toHaveAttribute('href', '/settings/app');
      expect(appLink).toHaveAttribute('data-search', '{}');

      // Root only: the signed-in user here is an admin.
      expect(screen.queryByRole('link', { name: /console operators/i })).not.toBeInTheDocument();

      expect(screen.queryByRole('link', { name: /audit log/i })).not.toBeInTheDocument();
    });
  });

  describe('User Scope Rendering', () => {
    beforeEach(() => {
      mockUseNavigationContext.mockReturnValue({
        scope: 'user',
        isAppliance: false,
        isUser: true,
        sections: USER_NAVIGATION_SECTIONS,
        searchPolicy: 'clear-all',
      });
      mockLocation.pathname = '/profile';
    });

    it('renders back button [ ← activeServer.name ] with Operator Scope label and Account section', () => {
      renderSidebar();

      const backButton = screen.getByRole('link', { name: 'Back to server console' });
      expect(backButton).toBeInTheDocument();
      expect(backButton).toHaveAttribute('href', '/dashboard');
      expect(within(backButton).getByText('Operator Scope')).toBeInTheDocument();
      expect(within(backButton).getByText('dayz (local)')).toBeInTheDocument();

      expect(screen.getByText('Account')).toBeInTheDocument();
      const profileLink = screen.getByRole('link', { name: /operator profile/i });
      expect(profileLink).toBeInTheDocument();
      expect(profileLink).toHaveAttribute('href', '/profile');
      expect(profileLink).toHaveAttribute('data-search', '{}');
    });
  });

  describe('Mobile Off-Canvas Drawer', () => {
    it('does not render mobile backdrop and drawer when closed', () => {
      renderSidebar();

      expect(screen.queryByTestId('mobile-sidebar-backdrop')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mobile-sidebar-drawer')).not.toBeInTheDocument();
    });

    it('slides the drawer in and fades the backdrop in when it opens', () => {
      renderSidebar();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });

      expect(screen.getByTestId('mobile-sidebar-drawer')).toHaveClass(
        'transition-transform',
        'starting:-translate-x-full',
      );
      expect(screen.getByTestId('mobile-sidebar-backdrop')).toHaveClass(
        'transition-opacity',
        'starting:opacity-0',
      );
    });

    it('renders mobile drawer and backdrop when isMobileSidebarOpen is true', () => {
      renderSidebar();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });

      expect(screen.getByTestId('mobile-sidebar-backdrop')).toBeInTheDocument();
      expect(screen.getByTestId('mobile-sidebar-drawer')).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Mobile Navigation' })).toBeInTheDocument();
    });

    it('closes mobile drawer when clicking backdrop or close button', () => {
      renderSidebar();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });

      // Click backdrop
      const backdrop = screen.getByTestId('mobile-sidebar-backdrop');
      fireEvent.click(backdrop);
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(false);

      // Re-open and click close button (X)
      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });
      const closeBtn = screen.getByRole('button', { name: 'Close navigation' });
      fireEvent.click(closeBtn);
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(false);
    });

    it('closes mobile drawer when clicking a navigation link inside the drawer', () => {
      renderSidebar();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });

      const drawer = screen.getByTestId('mobile-sidebar-drawer');
      const drawerLinks = drawer.querySelectorAll('a');
      expect(drawerLinks.length).toBeGreaterThan(0);

      fireEvent.click(drawerLinks[0]);
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(false);
    });

    it('closes mobile drawer on Escape key press but ignores other keys', () => {
      renderSidebar();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });

      // Non-Escape key does not close
      fireEvent.keyDown(window, { key: 'Enter' });
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(true);

      // Escape key closes
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(false);
    });

    it('marks the drawer for the global scroll lock only while it is open', () => {
      const { unmount } = renderSidebar();
      expect(document.querySelector('[data-scroll-lock]')).toBeNull();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });
      expect(screen.getByTestId('mobile-sidebar-drawer')).toHaveAttribute('data-scroll-lock');

      act(() => {
        useLayoutStore.getState().closeMobileSidebar();
      });
      expect(document.querySelector('[data-scroll-lock]')).toBeNull();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });
      expect(document.querySelector('[data-scroll-lock]')).not.toBeNull();

      unmount();
      expect(document.querySelector('[data-scroll-lock]')).toBeNull();
    });

    it('auto-closes mobile drawer on route pathname change', () => {
      const { rerender } = renderSidebar();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(true);

      // Change route pathname and re-render
      mockLocation.pathname = '/settings/server';
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <AuthProvider>
            <FeatureFlagsProvider>
              <Sidebar />
            </FeatureFlagsProvider>
          </AuthProvider>
        </QueryClientProvider>,
      );

      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(false);
    });

    it('renders brand header as a link navigating to /dashboard and closes mobile drawer on click', () => {
      const { container } = renderSidebar();

      act(() => {
        useLayoutStore.getState().openMobileSidebar();
      });

      const mobileDrawer = container.querySelector('#mobile-sidebar');
      expect(mobileDrawer).toBeInTheDocument();

      const brandLink = within(mobileDrawer as HTMLElement).getByRole('link', {
        name: 'Aegis CE Console Dashboard',
      });
      expect(brandLink).toBeInTheDocument();
      expect(brandLink).toHaveAttribute('href', '/dashboard');
      expect(brandLink).toHaveClass('cursor-pointer');

      const logoSvg = brandLink.querySelector('svg.aegis-logo');
      expect(logoSvg).toBeInTheDocument();
      expect(logoSvg).toHaveClass('animate-on-hover');
      expect(logoSvg).not.toHaveClass('is-loading');

      fireEvent.click(brandLink);
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(false);
    });
  });

  it('renders brand header as a link navigating to /dashboard with animate-on-hover logo in desktop sidebar', () => {
    const { container } = renderSidebar();

    const desktopSidebar = container.querySelector('#app-sidebar');
    expect(desktopSidebar).toBeInTheDocument();

    const brandLink = within(desktopSidebar as HTMLElement).getByRole('link', {
      name: 'Aegis CE Console Dashboard',
    });
    expect(brandLink).toBeInTheDocument();
    expect(brandLink).toHaveAttribute('href', '/dashboard');
    expect(brandLink).toHaveClass('cursor-pointer');

    const logoSvg = brandLink.querySelector('svg.aegis-logo');
    expect(logoSvg).toBeInTheDocument();
    expect(logoSvg).toHaveClass('animate-on-hover');
    expect(logoSvg).not.toHaveClass('is-loading');
  });

  describe('edition name in the logo', () => {
    afterEach(async () => {
      edition.name = 'CE';
      await i18n.changeLanguage('en-US');
    });

    it.each([
      ['en-US', 'CE', 'Aegis CE Console Dashboard', 'CONSOLE'],
      ['uk-UA', 'CE', 'Панель керування консолі Aegis CE', 'КОНСОЛЬ'],
      ['en-US', 'Lab', 'Aegis Lab Console Dashboard', 'CONSOLE'],
      ['uk-UA', 'Lab', 'Панель керування консолі Aegis Lab', 'КОНСОЛЬ'],
    ])(
      'shows it beside AEGIS in the rail and the drawer (%s, %s)',
      async (language, name, linkName, subtitle) => {
        edition.name = name;
        await i18n.changeLanguage(language);

        const { container } = renderSidebar();
        act(() => useLayoutStore.getState().openMobileSidebar());

        for (const id of ['#app-sidebar', '#mobile-sidebar']) {
          const link = within(container.querySelector(id) as HTMLElement).getByRole('link', {
            name: linkName,
          });
          const nameLine = within(link).getByText('AEGIS').parentElement;
          expect(within(link).getByText(name).parentElement).toBe(nameLine);
          expect(nameLine).toHaveClass('whitespace-nowrap');
          expect(within(link).getByText(subtitle)).toBeInTheDocument();
        }
      },
    );
  });
});

describe('mobile drawer focus (PBI-3, PBI-4)', () => {
  beforeEach(() => {
    mockUseActiveServer.mockReturnValue({ activeServer: mockActiveServer });
    mockUseNavigationContext.mockReturnValue({ scope: 'server', sections: [] });
  });

  afterEach(() => {
    act(() => useLayoutStore.getState().closeMobileSidebar());
  });

  it('takes focus, keeps Tab inside and gives focus back on Escape', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    renderSidebar();

    act(() => useLayoutStore.getState().openMobileSidebar());
    const drawer = screen.getByTestId('mobile-sidebar-drawer');
    const items = drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
    expect(drawer).toContainElement(document.activeElement as HTMLElement);

    items[items.length - 1].focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(items[items.length - 1]).toHaveFocus();

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('leaves the keys of a dialog above the drawer alone', () => {
    renderSidebar();
    act(() => useLayoutStore.getState().openMobileSidebar());
    const dialog = document.body.appendChild(document.createElement('dialog'));
    dialog.open = true;

    expect(fireEvent.keyDown(document.body, { key: 'Tab' })).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(true);
    dialog.remove();
  });

  it('closes when the window reaches the desktop width', () => {
    let onChange = () => {};
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      addEventListener: (_: string, listener: () => void) => (onChange = listener),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList);
    renderSidebar();
    act(() => useLayoutStore.getState().openMobileSidebar());

    act(() => onChange());

    expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(false);
    media.mockRestore();
  });
});
