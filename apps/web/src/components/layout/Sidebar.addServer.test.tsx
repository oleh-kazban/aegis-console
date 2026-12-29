import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FeatureFlagsProvider, i18n, useLayoutStore } from '@aegis/web/core';

import { Sidebar } from './Sidebar';

const navigate = vi.fn();
const setActiveServerId = vi.fn();
// Not the default server: a silent switch back to the default would be visible.
const server = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'DayZ Livonia',
  status: 'stopped',
  gamePort: 2402,
  isDefault: false,
  lastExit: null,
};

vi.mock('../../modules.generated', () => ({ modules: [] }));
vi.mock('./UserProfile', () => ({ UserProfile: () => null }));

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
      setActiveServerId,
    }),
    useNavigationContext: () => ({
      scope: 'server',
      isAppliance: false,
      sections: actual.SERVER_NAVIGATION_SECTIONS,
      searchPolicy: 'preserve-server',
    }),
  };
});

// A link records where a click would take the user.
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    onClick,
    className,
  }: {
    children: ReactNode;
    to: string;
    onClick?: () => void;
    className?: string;
  }) => (
    <a
      href={to}
      className={className}
      onClick={event => {
        event.preventDefault();
        onClick?.();
        navigate(to);
      }}
    >
      {children}
    </a>
  ),
  useLocation: () => ({ pathname: '/settings/server' }),
  useNavigate: () => navigate,
  useRouter: () => ({ invalidate: vi.fn() }),
}));

describe('Sidebar: Add new server', () => {
  it('opens one new server dialog from the selector without leaving the page', () => {
    useLayoutStore.setState({ isMobileSidebarOpen: false });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FeatureFlagsProvider>
          <Sidebar />
        </FeatureFlagsProvider>
      </QueryClientProvider>,
    );
    const trigger = screen.getByRole('button', { name: i18n.t('shell.serverSelector.select') });
    trigger.focus();
    fireEvent.click(trigger);

    fireEvent.click(screen.getByText(i18n.t('shell.serverSelector.addServer')));

    const dialogs = screen.queryAllByRole('dialog');
    expect(dialogs, 'open dialogs after "Add new server"').toHaveLength(1);
    const [dialog] = dialogs;
    expect(dialog).toHaveAccessibleName(i18n.t('serverSettings.create.title'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    expect(setActiveServerId).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: i18n.t('common.actions.cancel') }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  describe('neighbour cases', () => {
    const title = () => i18n.t('serverSettings.create.title');

    beforeEach(() => {
      vi.clearAllMocks();
      useLayoutStore.setState({ isMobileSidebarOpen: false });
    });

    function renderSidebar() {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <FeatureFlagsProvider>
            <Sidebar />
          </FeatureFlagsProvider>
        </QueryClientProvider>,
      );
    }

    // Opened after mount: the sidebar closes the drawer when it first reads the route.
    function openDrawer() {
      act(() => useLayoutStore.setState({ isMobileSidebarOpen: true }));
      return screen.getByTestId('mobile-sidebar-drawer');
    }

    function addServerFrom(container: HTMLElement) {
      const trigger = within(container).getByRole('button', {
        name: i18n.t('shell.serverSelector.select'),
      });
      fireEvent.click(trigger);
      fireEvent.click(within(container).getByText(i18n.t('shell.serverSelector.addServer')));
      return trigger;
    }

    const desktopRail = () => screen.getByRole('complementary');
    const cancel = () =>
      fireEvent.click(
        within(screen.getByRole('dialog', { name: title() })).getByRole('button', {
          name: i18n.t('common.actions.cancel'),
        }),
      );

    it('opens one dialog from the mobile drawer and returns focus to its selector', () => {
      renderSidebar();
      const drawer = openDrawer();

      const trigger = addServerFrom(drawer);

      expect(screen.getAllByRole('dialog', { name: title() })).toHaveLength(1);
      expect(document.querySelectorAll('dialog')).toHaveLength(1);
      expect(within(drawer).queryByRole('listbox')).not.toBeInTheDocument();
      expect(navigate).not.toHaveBeenCalled();
      expect(setActiveServerId).not.toHaveBeenCalled();

      cancel();

      expect(document.querySelector('dialog')).not.toBeInTheDocument();
      expect(useLayoutStore.getState().isMobileSidebarOpen).toBe(true);
      expect(trigger).toHaveFocus();
    });

    it('keeps the one dialog open when the drawer closes under it', () => {
      renderSidebar();
      addServerFrom(openDrawer());

      act(() => useLayoutStore.getState().closeMobileSidebar());

      expect(screen.queryByTestId('mobile-sidebar-drawer')).not.toBeInTheDocument();
      expect(screen.getAllByRole('dialog', { name: title() })).toHaveLength(1);
    });

    it('opens the dialog again after it was closed', () => {
      renderSidebar();
      addServerFrom(desktopRail());
      cancel();

      addServerFrom(desktopRail());

      expect(screen.getAllByRole('dialog', { name: title() })).toHaveLength(1);
    });
  });
});
