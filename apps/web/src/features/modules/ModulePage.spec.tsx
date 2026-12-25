import { act, screen, waitFor, within } from '@testing-library/react';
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
    const { history } = renderRoute('/modules/fake-patrol', mockAdminAuth);

    expect(await heading('Patrols')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(`Patrol body for ${A}, mounted for ${A}`)).toBeInTheDocument();
    expect(breadcrumb()).toHaveTextContent('Patrols');
    await waitFor(() => expect(document.title).toBe('Patrols · Alpha server · Aegis'));
    expect(history.location.search).toContain(A);
    expect(history.location.pathname).toBe('/modules/fake-patrol');
  });

  it('opens from the menu and keeps the selected server', async () => {
    const user = userEvent.setup();
    const { history } = renderRoute(`/dashboard?serverId=${B}`, mockAdminAuth);
    const menu = await screen.findByRole('navigation', { name: /expansion/i });

    await user.click(within(menu).getByRole('link', { name: 'Patrol menu' }));

    expect(await heading('Patrols')).toBeInTheDocument();
    expect(history.location.search).toContain(B);
  });

  it('has a page without a menu item', async () => {
    renderRoute('/modules/fake-loot', mockAdminAuth);

    expect(await heading('Loot')).toBeInTheDocument();
  });

  it('follows the current language in heading, breadcrumb and title', async () => {
    renderRoute('/modules/fake-patrol', mockAdminAuth);
    await heading('Patrols');

    await act(() => i18n.changeLanguage('uk-UA'));

    expect(await heading('Патрулі')).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: /breadcrumb|навігаційн|шлях/i }),
    ).toHaveTextContent('Патрулі');
    await waitFor(() => expect(document.title).toBe('Патрулі · Alpha server · Aegis'));
  });

  it('does not leave on a stale cached inactive state while it refetches', async () => {
    queryClient.setQueryData(serverQueryKeys.modules(A), modulesResponse(), { updatedAt: 1 });

    const { history } = renderRoute(`/modules/fake-patrol?serverId=${A}`, mockAdminAuth);

    expect(await heading('Patrols')).toBeInTheDocument();
    expect(history.location.pathname).toBe('/modules/fake-patrol');
  });
});

describe('redirect to the dashboard', () => {
  it.each(['fake-trader', 'unknown-id', 'fake-layers'])(
    'happens once and silently for %s (inactive, unknown or without a page)',
    async id => {
      const view = open(`/modules/${id}`);

      await expectSettledOnDashboard(view);
      expect(showToast.error).not.toHaveBeenCalledWith(
        'Could not load modules',
        expect.anything(),
        expect.anything(),
      );
      expect(listModules.mock.calls.every(([serverId]) => serverId === A)).toBe(true);
    },
  );

  it('keeps the selected server', async () => {
    const view = open(`/modules/fake-trader?serverId=${B}`);

    await expectSettledOnDashboard(view);
    expect(view.history.location.search).toContain(B);
  });

  it('happens when there is no server', async () => {
    listServers.mockResolvedValue([]);

    const { history, navigations } = open('/modules/fake-patrol');

    expect(await heading('Dashboard')).toBeInTheDocument();
    expect(navigations()).toBeLessThanOrEqual(NAVIGATION_BUDGET);
    expect(history.location.pathname).toBe('/dashboard');
    expect(listModules).not.toHaveBeenCalled();
  });

  it('happens when the open page becomes inactive', async () => {
    const view = open('/modules/fake-patrol');
    await heading('Patrols');
    listModules.mockResolvedValue(modulesResponse());

    await act(() => queryClient.invalidateQueries({ queryKey: serverQueryKeys.modules(A) }));

    await expectSettledOnDashboard(view);
  });

  it('happens after a switch to a server where the module is inactive', async () => {
    listModules.mockImplementation(async id =>
      modulesResponse(...(id === A ? ['fake-patrol'] : [])),
    );
    const view = open('/modules/fake-patrol');
    await heading('Patrols');

    await act(() => view.router.navigate({ to: '.', search: { serverId: B }, replace: true }));

    await expectSettledOnDashboard(view);
    expect(view.history.location.search).toContain(B);
  });
});

describe('server switch', () => {
  it('hides the old body while loading and remounts it for the new server', async () => {
    const finish = vi.fn<(value: ServerModulesResponseDto) => void>();
    const { history, router } = renderRoute('/modules/fake-patrol', mockAdminAuth);
    await heading('Patrols');
    listModules.mockImplementation(
      () => new Promise(resolve => finish.mockImplementation(resolve)),
    );

    await act(() => router.navigate({ to: '.', search: { serverId: B } }));

    await waitFor(() => expect(screen.queryByText(/Patrol body/)).not.toBeInTheDocument());
    expect(history.location.pathname).toBe('/modules/fake-patrol');

    await act(async () => finish(modulesResponse('fake-patrol')));

    expect(await screen.findByText(`Patrol body for ${B}, mounted for ${B}`)).toBeInTheDocument();
  });

  it('remounts the body between two servers with cached state', async () => {
    queryClient.setQueryData(serverQueryKeys.modules(B), modulesResponse('fake-patrol'));
    const { router } = renderRoute('/modules/fake-patrol', mockAdminAuth);
    await screen.findByText(`Patrol body for ${A}, mounted for ${A}`);

    await act(() => router.navigate({ to: '.', search: { serverId: B } }));

    expect(await screen.findByText(`Patrol body for ${B}, mounted for ${B}`)).toBeInTheDocument();
  });
});

describe('loading and failure', () => {
  it.each([
    ['the server list', () => listServers.mockImplementation(never)],
    ['the module list', () => listModules.mockImplementation(never)],
  ])('does not redirect while %s loads', async (_name, hold) => {
    hold();

    const { history } = renderRoute('/modules/fake-patrol', mockAdminAuth);

    await waitFor(() => expect(listServers).toHaveBeenCalled());
    await act(() => new Promise(resolve => setTimeout(resolve, 100)));
    expect(history.location.pathname).toBe('/modules/fake-patrol');
    expect(screen.queryByText(/Patrol body/)).not.toBeInTheDocument();
  });

  it.each([
    ['module list', () => listModules.mockRejectedValueOnce(new Error('down'))],
    ['server list', () => listServers.mockRejectedValueOnce(new Error('down'))],
  ])('stays on the URL when the %s fails and retries', async (name, fail) => {
    fail();
    const user = userEvent.setup();
    const { history } = renderRoute('/modules/fake-patrol', mockAdminAuth);

    expect(await screen.findByText('Could not load modules')).toBeInTheDocument();
    expect(history.location.pathname).toBe('/modules/fake-patrol');
    // The global handler shows one toast per message and window, so only the first case sees it.
    if (name === 'module list') expect(showToast.error).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await heading('Patrols')).toBeInTheDocument();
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
