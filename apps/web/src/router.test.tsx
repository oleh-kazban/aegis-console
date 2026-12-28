import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import {
  DEFAULT_MODULE_FLAGS,
  isServerRoute,
  queryClient,
  ROUTE_BREADCRUMBS,
} from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';
import { authStorage } from '@aegis/web/features/auth/auth.storage';
import { createAppRouter } from '@aegis/web/router';

import { mockAdminAuth, mockGuestAuth, renderRoute } from './__fixtures__/router-harness';

describe('Router Topology & Navigation', () => {
  beforeEach(() => {
    authStorage.clear();
    queryClient.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
  });

  it('redirects unauthenticated users to /sign-in preserving target in search', async () => {
    const { history } = renderRoute('/players', mockGuestAuth);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
      expect(history.location.pathname).toBe('/sign-in');
      expect(history.location.search).toContain('redirect');
    });
  });

  it('redirects root / to /dashboard for authenticated users', async () => {
    renderRoute('/', mockAdminAuth);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    });
  });

  it.each(['/players', '/players?tab=bans'])('renders the Players page on %s', async path => {
    vi.spyOn(apiClient.servers, 'list').mockResolvedValue([]);
    renderRoute(path, mockAdminAuth);

    expect(await screen.findByRole('heading', { level: 1, name: 'Players' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /add dayz server/i })).toBeInTheDocument();
    expect(screen.queryByText(/moderation/i)).not.toBeInTheDocument();
  });

  it('renders Mods Management page on /mods when feature is enabled', async () => {
    const serverId = '11111111-1111-4111-a111-111111111111';
    vi.spyOn(apiClient.servers, 'list').mockResolvedValue([
      {
        id: serverId,
        name: 'DayZ (Local)',
        description: null,
        status: 'stopped',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        isDefault: true,
        lastExit: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    vi.spyOn(apiClient.mods, 'list').mockResolvedValue({
      mods: [],
      launchPreview: {
        modFlag: '',
        serverModFlag: '',
        combinedArgs: [],
        missingFolderCount: 0,
      },
      updateAvailableCount: 0,
    });

    renderRoute('/mods', mockAdminAuth);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /mods management/i })).toBeInTheDocument();
    });
  });

  it('redirects /mods to /dashboard when modsManager feature is disabled', async () => {
    renderRoute('/mods', mockAdminAuth, {
      ...DEFAULT_MODULE_FLAGS,
      modsManager: false,
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    });
  });

  it.each([
    '/world',
    '/world/map',
    '/world/loot',
    '/system',
    '/economy',
    '/economy/types',
    '/economy/cfgspawnabletypes',
    '/settings/discord',
  ])('shows the not-found page, without a redirect, at the old address %s', async address => {
    renderRoute('/no-such-page', mockAdminAuth);
    const unknown = (await screen.findAllByRole('heading'))[0].textContent ?? '';
    cleanup();

    const { history } = renderRoute(address, mockAdminAuth);

    expect(await screen.findByRole('heading', { name: unknown })).toBeInTheDocument();
    expect(history.location.pathname).toBe(address);
  });

  it.each([
    ['/settings/app', 'Aegis Appliance Settings'],
    ['/settings/automation', 'Automation & Watchdog'],
  ])('still opens the placeholder page at %s', async (path, title) => {
    renderRoute(path, mockAdminAuth);

    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('renders /settings/operators for root and /settings/steam for operators', async () => {
    vi.spyOn(apiClient.steam, 'getSettings').mockResolvedValueOnce({
      id: 'default',
      steamCmdPath: 'C:\\steamcmd\\steamcmd.exe',
      steamWorkshopPath: 'C:\\DayZServer\\steamapps\\workshop',
      steamMetaPath: 'C:\\DayZServer\\steamapps',
      authMode: 'anonymous',
      steamUsername: null,
      hasPassword: false,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      hasBranchPassword: false,
      hasSteamWebApiKey: false,
      sessionStatus: 'UNAUTHENTICATED',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    vi.spyOn(apiClient.operators, 'list').mockResolvedValue({ operators: [] });
    const operatorsView = renderRoute('/settings/operators', {
      ...mockAdminAuth,
      user: { id: 'usr-root', username: 'owner', email: '', role: 'root' },
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Console Operators' })).toBeInTheDocument();
    });
    operatorsView.unmount();

    renderRoute('/settings/steam', mockAdminAuth);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Steam CMD & Workshop' })).toBeInTheDocument();
    });
  });

  it('opens the audit log for root (audit AC-11)', async () => {
    vi.spyOn(apiClient.audit, 'list').mockResolvedValue({
      entries: [],
      total: 0,
      page: 1,
      pageSize: 25,
    });
    vi.spyOn(apiClient.audit, 'filters').mockResolvedValue({ operators: [], servers: [] });
    vi.spyOn(apiClient.servers, 'list').mockResolvedValue([]);

    renderRoute('/audit', {
      ...mockAdminAuth,
      user: { id: 'usr-root', username: 'owner', email: '', role: 'root' },
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'Audit log' })).toBeInTheDocument();
  });

  it('sends an admin from /audit to the dashboard (audit AC-14)', async () => {
    const list = vi.spyOn(apiClient.audit, 'list');
    const { history } = renderRoute('/audit', mockAdminAuth);

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(history.location.pathname).toBe('/dashboard');
    expect(list).not.toHaveBeenCalled();
  });

  it('sends an admin from /settings/operators to the dashboard (AC-2)', async () => {
    const list = vi.spyOn(apiClient.operators, 'list');
    const { history } = renderRoute('/settings/operators', mockAdminAuth);

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(history.location.pathname).toBe('/dashboard');
    expect(list).not.toHaveBeenCalled();
  });

  const flaggedAuth = {
    ...mockAdminAuth,
    user: {
      id: 'usr-new',
      username: 'helper',
      email: '',
      role: 'admin' as const,
      mustChangePassword: true,
    },
  };

  it.each(['/', '/dashboard', '/profile', '/settings/operators', '/sign-in', '/setup', '/nope'])(
    'keeps a temporary password on the change screen from %s (AC-8)',
    async path => {
      const profile = vi.spyOn(apiClient.profile, 'get');
      const { history } = renderRoute(path, flaggedAuth);

      expect(
        await screen.findByRole('heading', { level: 2, name: 'Set your own password' }),
      ).toBeInTheDocument();
      expect(history.location.pathname).toBe('/change-password');
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
      expect(profile).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['an unflagged user', mockAdminAuth, '/dashboard'],
    ['a signed-out visitor', mockGuestAuth, '/sign-in'],
  ])('moves %s away from /change-password', async (_name, auth, target) => {
    const { history } = renderRoute('/change-password', auth);

    await waitFor(() => expect(history.location.pathname).toBe(target));
  });

  it('redirects /logs index route to /logs/rpt', async () => {
    renderRoute('/logs', mockAdminAuth);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /server logs/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'RPT', selected: true })).toBeInTheDocument();
    });
  });

  it('renders accurate Header breadcrumb from route staticData on subroutes (/logs/adm and /settings/backups)', async () => {
    renderRoute('/logs/adm', mockAdminAuth);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'ADM', selected: true })).toBeInTheDocument();
      const breadcrumbNav = screen.getByRole('navigation', { name: 'Breadcrumb' });
      expect(breadcrumbNav).toHaveTextContent('Administration logs');
    });
  });

  it('attaches staticData.breadcrumb to every leaf route under authedRoute matching ROUTE_BREADCRUMBS', () => {
    const router = createAppRouter();
    const topRoutes = (router.routeTree.children ?? []) as {
      id?: string;
      children?: { options?: { staticData?: { breadcrumb?: string } } }[];
    }[];
    const authedNode = topRoutes.find(route => route.id === '/authed');
    expect(authedNode).toBeDefined();

    const leafRoutes = (authedNode?.children ?? []).filter(route =>
      Boolean(route.options?.staticData?.breadcrumb),
    );
    expect(leafRoutes).toHaveLength(Object.keys(ROUTE_BREADCRUMBS).length);
  });

  describe('tab title and unknown URLs', () => {
    const server = {
      id: '11111111-1111-4111-a111-111111111111',
      name: 'Chernarus Live',
      description: null,
      status: 'stopped' as const,
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      isDefault: true,
      lastExit: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    beforeEach(() => {
      document.title = '';
    });

    it.each(Object.entries(ROUTE_BREADCRUMBS))(
      'titles %s with its breadcrumb label and the active server',
      async (path, label) => {
        vi.spyOn(apiClient.servers, 'list').mockResolvedValue([server]);
        // The operators and audit pages open for root only.
        const root = { id: 'usr-root', username: 'owner', email: '', role: 'root' as const };
        renderRoute(
          path,
          path === '/settings/operators' || path === '/audit'
            ? { ...mockAdminAuth, user: root }
            : mockAdminAuth,
        );

        // ROUTE_BREADCRUMBS holds dictionary keys; the title shows the English text.
        const text = i18n.t(label);
        const expected = isServerRoute(path)
          ? `${text} · ${server.name} · Aegis CE`
          : `${text} · Aegis CE`;
        await waitFor(() => {
          expect(document.title).toBe(expected);
        });
      },
    );

    it('omits the server name when no server is registered', async () => {
      vi.spyOn(apiClient.servers, 'list').mockResolvedValue([]);
      renderRoute('/dashboard', mockAdminAuth);

      await waitFor(() => {
        expect(document.title).toBe('Dashboard · Aegis CE');
      });
    });

    it('titles the sign-in page "Sign in · Aegis CE"', async () => {
      renderRoute('/sign-in', mockGuestAuth);

      await waitFor(() => {
        expect(document.title).toBe('Sign in · Aegis CE');
      });
    });

    it('registers a notFoundComponent on the root route', () => {
      const router = createAppRouter();
      expect(router.routeTree.options.notFoundComponent).toBeDefined();
    });

    it('shows the Page not found page inside the shell for a signed-in user', async () => {
      vi.spyOn(apiClient.servers, 'list').mockResolvedValue([server]);
      const { history } = renderRoute('/no-such-page', mockAdminAuth);

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
      ).toBeVisible();
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
      await waitFor(() => {
        expect(document.title).toBe('Page not found · Aegis CE');
      });
      // The server list arrives after the first render: neither the title nor the URL may change.
      await waitFor(() => expect(apiClient.servers.list).toHaveBeenCalled());
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(document.title).toBe('Page not found · Aegis CE');
      expect(history.location.pathname).toBe('/no-such-page');
      expect(history.location.search).toBe('');
    });

    it('sends a signed-out visitor from an unknown URL to /sign-in', async () => {
      const { history } = renderRoute('/no-such-page', mockGuestAuth);

      await waitFor(() => {
        expect(history.location.pathname).toBe('/sign-in');
      });
      expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    });
  });
});
