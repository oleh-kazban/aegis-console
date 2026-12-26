import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerModulesResponseDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { queryClient, serverQueryKeys } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';
import { authStorage } from '@aegis/web/features/auth/auth.storage';

import { mockAdminAuth, renderRoute } from '../../__fixtures__/router-harness';
import { fakeServer, modulesResponse } from '../../core/modules/__fixtures__/fake-modules';

vi.mock('../../modules.generated', async () => ({
  modules: (await import('../../core/modules/__fixtures__/fake-modules')).fakeModules,
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const servers = [fakeServer(A, 'Alpha server', true), fakeServer(B, 'Beta server', false)];
const never = () => new Promise<never>(() => undefined);

let listServers: MockInstance<typeof apiClient.servers.list>;
let listModules: MockInstance<typeof apiClient.serverModules.list>;
const defaults = queryClient.getDefaultOptions();

beforeEach(() => {
  authStorage.clear();
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, retry: false } });
  document.title = '';
  listServers = vi.spyOn(apiClient.servers, 'list').mockResolvedValue(servers);
  listModules = vi
    .spyOn(apiClient.serverModules, 'list')
    .mockImplementation(async () => modulesResponse('fake-patrol', 'fake-loot', 'fake-layers'));
  vi.spyOn(showToast, 'error').mockImplementation(() => '');
});

afterEach(async () => {
  vi.restoreAllMocks();
  queryClient.setDefaultOptions(defaults);
  queryClient.clear();
  await i18n.changeLanguage('en-US');
});

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const breadcrumb = () => screen.getByRole('navigation', { name: 'Breadcrumb' });

/**
 * A redirect that never settles spins in microtasks, where no test timeout can end it. So this
 * drops navigations after a generous budget: the test then fails instead of hanging the run.
 */
function open(path: string) {
  const view = renderRoute(path, mockAdminAuth);
  const navigate = view.router.navigate;
  let calls = 0;
  view.router.navigate = options =>
    ++calls > NAVIGATION_BUDGET ? Promise.resolve() : navigate(options);
  return { ...view, navigations: () => calls };
}

const NAVIGATION_BUDGET = 20;

/** Arrives on the dashboard, replacing the entry, and stays there. */
async function expectSettledOnDashboard({ history, navigations }: ReturnType<typeof open>) {
  expect(await heading('Dashboard')).toBeInTheDocument();
  await waitFor(() => expect(history.location.search).toContain('serverId='));
  const onChange = vi.fn();
  const unsubscribe = history.subscribe(onChange);
  await act(() => new Promise(resolve => setTimeout(resolve, 100)));
  unsubscribe();
  expect(onChange).not.toHaveBeenCalled();
  expect(navigations()).toBeLessThanOrEqual(NAVIGATION_BUDGET);
  expect(history.location.pathname).toBe('/dashboard');
  expect(history).toHaveLength(1);
}

describe('an active module page', () => {
  it('renders on first load with heading, breadcrumb, title and serverId', async () => {
    const { history } = renderRoute('/modules/fake-patrol/routes', mockAdminAuth);

    expect(await heading('Patrol routes')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(`Patrol routes body for ${A}, mounted for ${A}`)).toBeInTheDocument();
    expect(breadcrumb()).toHaveTextContent('Patrol routes');
    await waitFor(() => expect(document.title).toBe('Patrol routes · Alpha server · Aegis CE'));
    expect(history.location.search).toContain(A);
    expect(history.location.pathname).toBe('/modules/fake-patrol/routes');
  });

  it('opens from the menu and keeps the selected server', async () => {
    const user = userEvent.setup();
    const { history } = renderRoute(`/dashboard?serverId=${B}`, mockAdminAuth);
    await user.click(await screen.findByRole('link', { name: 'Patrol menu' }));

    expect(await heading('Patrol routes')).toBeInTheDocument();
    expect(history.location.search).toContain(B);
  });

  it('has a page without a menu item', async () => {
    renderRoute('/modules/fake-loot/main', mockAdminAuth);

    expect(await heading('Loot table')).toBeInTheDocument();
  });

  it('follows the current language in breadcrumb and title', async () => {
    renderRoute('/modules/fake-patrol/routes', mockAdminAuth);
    await heading('Patrol routes');

    await act(() => i18n.changeLanguage('uk-UA'));

    expect(await screen.findByRole('navigation', { name: /навігаційн|шлях/i })).toHaveTextContent(
      'Маршрути',
    );
    await waitFor(() => expect(document.title).toBe('Маршрути · Alpha server · Aegis CE'));
  });

  it('does not leave on a stale cached inactive state while it refetches', async () => {
    queryClient.setQueryData(serverQueryKeys.modules(A), modulesResponse(), { updatedAt: 1 });

    const { history } = renderRoute(`/modules/fake-patrol/routes?serverId=${A}`, mockAdminAuth);

    expect(await heading('Patrol routes')).toBeInTheDocument();
    expect(history.location.pathname).toBe('/modules/fake-patrol/routes');
  });
});

describe('redirect to the dashboard', () => {
  it.each([
    'fake-trader/market',
    'unknown-id/main',
    'fake-layers/main',
    'fake-patrol/nope',
    'fake-patrol',
  ])('happens once and silently for %s (inactive, unknown or the bare address)', async address => {
    const view = open(`/modules/${address}`);

    await expectSettledOnDashboard(view);
    expect(showToast.error).not.toHaveBeenCalledWith(
      'Could not load modules',
      expect.anything(),
      expect.anything(),
    );
    expect(listModules.mock.calls.every(([serverId]) => serverId === A)).toBe(true);
  });

  it('keeps the selected server', async () => {
    const view = open(`/modules/fake-trader/market?serverId=${B}`);

    await expectSettledOnDashboard(view);
    expect(view.history.location.search).toContain(B);
  });

  it('happens when the open page becomes inactive', async () => {
    const view = open('/modules/fake-patrol/routes');
    await heading('Patrol routes');
    listModules.mockResolvedValue(modulesResponse());

    await act(() => queryClient.invalidateQueries({ queryKey: serverQueryKeys.modules(A) }));

    await expectSettledOnDashboard(view);
  });

  it('happens after a switch to a server where the module is inactive', async () => {
    listModules.mockImplementation(async id =>
      modulesResponse(...(id === A ? ['fake-patrol'] : [])),
    );
    const view = open('/modules/fake-patrol/routes');
    await heading('Patrol routes');

    await act(() => view.router.navigate({ to: '.', search: { serverId: B }, replace: true }));

    await expectSettledOnDashboard(view);
    expect(view.history.location.search).toContain(B);
  });
});

describe('with no server registered', () => {
  beforeEach(() => listServers.mockResolvedValue([]));

  it.each([
    ['routes', 'Patrol routes'],
    ['log', 'Patrol log'],
  ])('keeps the address of %s and lets the page show its state', async (page, name) => {
    const { history } = renderRoute(`/modules/fake-patrol/${page}`, mockAdminAuth);

    expect(
      await screen.findByText(`${name} body for no server, mounted for no server`),
    ).toBeInTheDocument();
    expect(history.location.pathname).toBe(`/modules/fake-patrol/${page}`);
    expect(screen.queryByRole('link', { name: 'Patrol menu' })).not.toBeInTheDocument();
    expect(listModules).not.toHaveBeenCalled();
  });

  it('still redirects an unknown page', async () => {
    const { history } = open('/modules/fake-patrol/nope');

    expect(await heading('Dashboard')).toBeInTheDocument();
    expect(history.location.pathname).toBe('/dashboard');
  });
});

describe('switching between pages of a module', () => {
  it('changes heading, breadcrumb and title and keeps no typed text', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/modules/fake-patrol/routes', mockAdminAuth);
    await user.type(await screen.findByRole('textbox', { name: 'Patrol routes note' }), 'draft');

    await act(() =>
      router.navigate({
        to: '/modules/$moduleId/$pageId',
        params: { moduleId: 'fake-patrol', pageId: 'setup' },
        search: { serverId: A },
      }),
    );

    expect(await heading('Patrol setup')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Patrol setup note' })).toHaveValue('');
    expect(breadcrumb()).toHaveTextContent('Patrol setup');
    await waitFor(() => expect(document.title).toBe('Patrol setup · Alpha server · Aegis CE'));
  });
});

describe('server switch', () => {
  it('hides the old body while loading and remounts it for the new server', async () => {
    const finish = vi.fn<(value: ServerModulesResponseDto) => void>();
    const { history, router } = renderRoute('/modules/fake-patrol/routes', mockAdminAuth);
    await heading('Patrol routes');
    listModules.mockImplementation(
      () => new Promise(resolve => finish.mockImplementation(resolve)),
    );

    await act(() => router.navigate({ to: '.', search: { serverId: B } }));

    await waitFor(() => expect(screen.queryByText(/Patrol routes body/)).not.toBeInTheDocument());
    expect(history.location.pathname).toBe('/modules/fake-patrol/routes');

    await act(async () => finish(modulesResponse('fake-patrol')));

    expect(
      await screen.findByText(`Patrol routes body for ${B}, mounted for ${B}`),
    ).toBeInTheDocument();
  });

  it('remounts the body between two servers with cached state', async () => {
    queryClient.setQueryData(serverQueryKeys.modules(B), modulesResponse('fake-patrol'));
    const { router } = renderRoute('/modules/fake-patrol/routes', mockAdminAuth);
    await screen.findByText(`Patrol routes body for ${A}, mounted for ${A}`);

    await act(() => router.navigate({ to: '.', search: { serverId: B } }));

    expect(
      await screen.findByText(`Patrol routes body for ${B}, mounted for ${B}`),
    ).toBeInTheDocument();
  });
});

describe('loading and failure', () => {
  it.each([
    ['the server list', () => listServers.mockImplementation(never)],
    ['the module list', () => listModules.mockImplementation(never)],
  ])('does not redirect while %s loads', async (_name, hold) => {
    hold();

    const { history } = renderRoute('/modules/fake-patrol/routes', mockAdminAuth);

    await waitFor(() => expect(listServers).toHaveBeenCalled());
    await act(() => new Promise(resolve => setTimeout(resolve, 100)));
    expect(history.location.pathname).toBe('/modules/fake-patrol/routes');
    expect(screen.queryByText(/Patrol routes body/)).not.toBeInTheDocument();
  });

  it.each([
    ['module list', () => listModules.mockRejectedValueOnce(new Error('down'))],
    ['server list', () => listServers.mockRejectedValueOnce(new Error('down'))],
  ])('stays on the URL when the %s fails and retries', async (name, fail) => {
    fail();
    const user = userEvent.setup();
    const { history } = renderRoute('/modules/fake-patrol/routes', mockAdminAuth);

    expect(await screen.findByText('Could not load modules')).toBeInTheDocument();
    expect(history.location.pathname).toBe('/modules/fake-patrol/routes');
    // The global handler shows one toast per message and window, so only the first case sees it.
    if (name === 'module list') expect(showToast.error).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await heading('Patrol routes')).toBeInTheDocument();
  });
});

describe('the settings route', () => {
  it('renders the modules page with its breadcrumb', async () => {
    renderRoute('/settings/modules', mockAdminAuth);

    expect(await heading('Modules')).toBeInTheDocument();
    expect(await screen.findByRole('combobox', { name: 'Mode for Patrols' })).toBeInTheDocument();
    expect(breadcrumb()).toHaveTextContent('Modules');
  });
});
