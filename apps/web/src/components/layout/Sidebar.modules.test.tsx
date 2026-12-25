import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import {
  APPLIANCE_NAVIGATION_SECTIONS,
  DEFAULT_MODULE_FLAGS,
  FeatureFlagsProvider,
  SERVER_NAVIGATION_SECTIONS,
  serverQueryKeys,
  useLayoutStore,
} from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import {
  allFakeModules,
  fakeModules,
  modulesResponse,
} from '../../core/modules/__fixtures__/fake-modules';

import { Sidebar } from './Sidebar';

const state = vi.hoisted(() => ({
  server: null as { id: string; name: string } | null,
  scope: 'server',
}));

vi.mock('../../modules.generated', async () => ({
  modules: (await import('../../core/modules/__fixtures__/fake-modules')).fakeModules,
}));
vi.mock('./ServerSelector', () => ({ ServerSelector: () => null }));
vi.mock('./UserProfile', () => ({ UserProfile: () => null }));
vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => ({ activeServer: state.server, isLoading: false, error: null }),
    useNavigationContext: () => ({
      scope: state.scope,
      sections:
        state.scope === 'server'
          ? actual.SERVER_NAVIGATION_SECTIONS
          : actual.APPLIANCE_NAVIGATION_SECTIONS,
    }),
  };
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search }: { children: ReactNode; to: string; search?: unknown }) => (
    <a href={to} data-search={JSON.stringify(typeof search === 'function' ? search({}) : search)}>
      {children}
    </a>
  ),
  useLocation: () => ({ pathname: '/dashboard' }),
}));

const A = { id: '11111111-1111-4111-8111-111111111111', name: 'A' };
const B = { id: '22222222-2222-4222-8222-222222222222', name: 'B' };

let client: QueryClient;
let list: MockInstance<typeof apiClient.serverModules.list>;

const view = (world = true) => (
  <QueryClientProvider client={client}>
    <FeatureFlagsProvider initialFlags={{ ...DEFAULT_MODULE_FLAGS, worldMap: world }}>
      <Sidebar />
    </FeatureFlagsProvider>
  </QueryClientProvider>
);
const expansion = () => screen.queryByRole('navigation', { name: /expansion/i });
const configurationLinks = () => within(screen.getByRole('navigation', { name: /configuration/i }));
const loaded = () => waitFor(() => expect(client.isFetching()).toBe(0));

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  state.server = A;
  state.scope = 'server';
  useLayoutStore.setState({ isMobileSidebarOpen: false });
  list = vi
    .spyOn(apiClient.serverModules, 'list')
    .mockImplementation(async () => modulesResponse('fake-patrol', 'fake-loot', 'fake-trader'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  fakeModules.splice(0, fakeModules.length, ...allFakeModules);
  await i18n.changeLanguage('en-US');
});

describe('the Modules item', () => {
  it('is the last core Configuration item and keeps the server', async () => {
    render(view());
    await loaded();

    const links = configurationLinks().getAllByRole('link');
    // Module items follow the core items of the section.
    expect(links.at(-2)).toHaveTextContent('Modules');
    expect(links.at(-2)).toHaveAttribute('href', '/settings/modules');
    expect(links.at(-2)).toHaveAttribute('data-search', JSON.stringify({ serverId: A.id }));
  });

  it('is in the mobile drawer too, with the Expansion section', async () => {
    useLayoutStore.setState({ isMobileSidebarOpen: true });
    render(view());
    act(() => useLayoutStore.setState({ isMobileSidebarOpen: true }));
    await loaded();

    const drawer = within(screen.getByTestId('mobile-sidebar-drawer'));
    expect(drawer.getByRole('link', { name: 'Modules' })).toBeInTheDocument();
    expect(drawer.getByRole('link', { name: 'Patrol menu' })).toBeInTheDocument();
  });

  it('is inert with no server, with no Expansion section and no request', () => {
    state.server = null;

    render(view());

    expect(screen.queryByRole('link', { name: 'Modules' })).not.toBeInTheDocument();
    expect(screen.getByText('Modules').closest('[aria-disabled="true"]')).not.toBeNull();
    expect(expansion()).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  it('and the section and request are absent for a build with no modules', () => {
    fakeModules.splice(0);

    render(view());

    expect(screen.queryByText('Modules')).not.toBeInTheDocument();
    expect(expansion()).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });
});

const links = (name: RegExp) =>
  within(screen.getByRole('navigation', { name }))
    .getAllByRole('link')
    .map(link => link.getAttribute('href'));
const moduleLinks = () =>
  screen
    .queryAllByRole('link')
    .map(link => link.getAttribute('href'))
    .filter(href => href?.startsWith('/modules/'));

describe('module menu items', () => {
  it('sit in the section their page names, after the core items, in build then page order', async () => {
    render(view());
    await screen.findByRole('link', { name: 'Patrol menu' });

    expect(links(/world/i).slice(-2)).toEqual([
      '/modules/fake-patrol/routes',
      '/modules/fake-trader/market',
    ]);
    expect(links(/world/i).length).toBeGreaterThan(2);
    expect(links(/configuration/i).slice(-2)).toEqual([
      '/settings/modules',
      '/modules/fake-patrol/setup',
    ]);
    expect(links(/expansion/i)).toEqual(['/modules/fake-trader/extra']);
    expect(screen.getAllByRole('navigation').at(-1)).toBe(expansion());
    expect(moduleLinks()).toHaveLength(4);
    expect(screen.getByRole('link', { name: 'Patrol menu' })).toHaveAttribute(
      'data-search',
      JSON.stringify({ serverId: A.id }),
    );
  });

  it('draws the icon the page names as decoration', async () => {
    render(view());

    const link = await screen.findByRole('link', { name: 'Patrol menu' });

    const icon = link.querySelector('svg');
    expect(icon).toHaveClass('lucide-shield');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps a section with only its module items when the World flag is off', async () => {
    render(view(false));
    await screen.findByRole('link', { name: 'Patrol menu' });

    expect(links(/world/i)).toEqual(['/modules/fake-patrol/routes', '/modules/fake-trader/market']);
  });

  it('leaves no empty section with the World flag off and no module item', async () => {
    list.mockResolvedValue(modulesResponse());

    render(view(false));
    await loaded();

    expect(screen.queryByRole('navigation', { name: /world/i })).not.toBeInTheDocument();
  });

  it('uses the menu labels of the current language', async () => {
    await i18n.changeLanguage('uk-UA');

    render(view());

    expect(await screen.findByRole('link', { name: 'Меню патрулів' })).toBeInTheDocument();
    expect(screen.getByText('Розширення')).toBeInTheDocument();
  });

  it.each([
    ['only modules without a menu item are active', async () => modulesResponse('fake-loot')],
    ['the list fails to load', () => Promise.reject(new Error('down'))],
    ['the list is loading', () => new Promise<never>(() => undefined)],
  ])('are absent, with no Expansion section, when %s', async (name, answer) => {
    list.mockImplementation(answer);

    render(view());
    await waitFor(() => expect(list).toHaveBeenCalled());
    if (name !== 'the list is loading') await loaded();

    expect(moduleLinks()).toEqual([]);
    expect(screen.queryByText('Expansion')).not.toBeInTheDocument();
  });

  it('are not shown outside the server scope', async () => {
    state.scope = 'appliance';

    render(view());
    await loaded();

    expect(SERVER_NAVIGATION_SECTIONS).not.toBe(APPLIANCE_NAVIGATION_SECTIONS);
    expect(moduleLinks()).toEqual([]);
    expect(expansion()).not.toBeInTheDocument();
  });

  it('follow a state change of the server', async () => {
    render(view());
    await screen.findByRole('link', { name: 'Patrol menu' });
    list.mockResolvedValue(modulesResponse());

    await act(() => client.invalidateQueries({ queryKey: serverQueryKeys.modules(A.id) }));

    await waitFor(() => expect(moduleLinks()).toEqual([]));
    expect(expansion()).not.toBeInTheDocument();
  });

  it('of the previous server are hidden until the new list arrives', async () => {
    const { rerender } = render(view());
    await screen.findByRole('link', { name: 'Patrol menu' });
    list.mockImplementation(() => new Promise(() => undefined));
    state.server = B;

    rerender(view());

    expect(moduleLinks()).toEqual([]);
    expect(list).toHaveBeenLastCalledWith(B.id);
  });
});
