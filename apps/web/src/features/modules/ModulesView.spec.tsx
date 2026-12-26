import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerModulesResponseDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { queryClient, serverQueryKeys } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import { allFakeModules, fakeModules } from '../../core/modules/__fixtures__/fake-modules';
import { moduleQueryKey } from '../../core/modules/module-query-key';

import { ModulesView } from './ModulesView';

const active = vi.hoisted(() => ({
  value: { activeServer: null as { id: string } | null, isLoading: false },
}));
const navigate = vi.hoisted(() => vi.fn());

vi.mock('../../modules.generated', async () => ({
  modules: (await import('../../core/modules/__fixtures__/fake-modules')).fakeModules,
}));
vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: () => active.value,
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const stored = (): ServerModulesResponseDto => ({
  modules: [
    { id: 'fake-patrol', state: 'auto', detected: true, active: true },
    { id: 'fake-loot', state: 'off', detected: false, active: false },
    { id: 'ghost-id', state: 'on', detected: false, active: true },
  ],
});

const view = () => (
  <QueryClientProvider client={queryClient}>
    <ModulesView />
  </QueryClientProvider>
);
const control = (name: string) => screen.findByRole('combobox', { name: `Mode for ${name}` });
const never = () => new Promise<never>(() => undefined);

async function choose(name: string, option: string) {
  const user = userEvent.setup();
  await user.click(await control(name));
  await user.click(await screen.findByRole('option', { name: option }));
  return user;
}

let list: MockInstance<typeof apiClient.serverModules.list>;
let setState: MockInstance<typeof apiClient.serverModules.setState>;
const defaults = queryClient.getDefaultOptions();

beforeEach(() => {
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, retry: false } });
  active.value = { activeServer: { id: A }, isLoading: false };
  list = vi.spyOn(apiClient.serverModules, 'list').mockImplementation(async () => stored());
  setState = vi.spyOn(apiClient.serverModules, 'setState').mockResolvedValue(undefined as never);
  vi.spyOn(showToast, 'success').mockImplementation(() => '');
  vi.spyOn(showToast, 'error').mockImplementation(() => '');
});

afterEach(async () => {
  vi.restoreAllMocks();
  queryClient.setDefaultOptions(defaults);
  queryClient.clear();
  fakeModules.splice(0, fakeModules.length, ...allFakeModules);
  await i18n.changeLanguage('en-US');
});

describe('the module list', () => {
  it('shows every module, inactive ones too, with name, stored state and detection', async () => {
    render(view());

    expect(await control('Patrols')).toHaveTextContent('Auto');
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByRole('heading', { level: 2, name: 'Patrols' })).toBeInTheDocument();
    expect(within(rows[0]).getByText('Detected')).toBeInTheDocument();
    expect(within(rows[1]).getByRole('combobox')).toHaveTextContent('Off');
    expect(within(rows[1]).getByText('Not detected')).toBeInTheDocument();
    expect(within(rows[2]).getByRole('heading', { name: 'ghost-id' })).toBeInTheDocument();
    expect(within(rows[2]).getByRole('combobox')).toHaveTextContent('On');
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledWith(A);
  });

  it('shows names and control names in the current language', async () => {
    await i18n.changeLanguage('uk-UA');

    render(view());

    expect(await screen.findByRole('heading', { level: 2, name: 'Патрулі' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Режим модуля Патрулі' })).toBeInTheDocument();
  });
});

describe('a module that requires no addon', () => {
  beforeEach(() => {
    const [patrol, loot] = allFakeModules;
    const free = { ...patrol, manifest: { ...patrol.manifest, requires: { addons: [] } } };
    fakeModules.splice(0, fakeModules.length, free, loot);
  });

  it('shows no detection tag, while a module that requires one keeps it', async () => {
    render(view());

    await control('Patrols');
    const [free, required] = screen.getAllByRole('listitem');
    expect(within(free).queryByText(/detected/i)).not.toBeInTheDocument();
    expect(within(free).getByRole('combobox')).toHaveTextContent('Auto');
    expect(within(required).getByText('Not detected')).toBeInTheDocument();
  });

  it('has no tag placeholder while loading', () => {
    list.mockImplementation(never);

    render(view());

    const [free, required] = screen.getAllByRole('listitem');
    const placeholders = (row: HTMLElement) => row.querySelectorAll('.animate-pulse').length;
    expect(placeholders(free)).toBe(placeholders(required) - 1);
  });
});

describe('changing a state', () => {
  it('saves at once, shows the green toast and refreshes the list and the map', async () => {
    queryClient.setQueryData(moduleQueryKey(A, 'world', 'tactical'), {});
    render(view());

    await choose('Patrols', 'Off');

    expect(setState).toHaveBeenCalledWith(A, 'fake-patrol', { state: 'off' });
    await waitFor(() =>
      expect(showToast.success).toHaveBeenCalledWith(
        'Module updated',
        'Patrols: mode set to Off.',
        undefined,
      ),
    );
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(queryClient.getQueryState(moduleQueryKey(A, 'world', 'tactical'))?.isInvalidated).toBe(
      true,
    );
  });

  it('disables only that control, showing the chosen value, until the stored state is back', async () => {
    const finishReload = vi.fn<(value: ServerModulesResponseDto) => void>();
    render(view());
    const patrols = await control('Patrols');
    list.mockImplementation(() => new Promise(resolve => finishReload.mockImplementation(resolve)));

    await choose('Patrols', 'Off');

    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(patrols).toBeDisabled();
    expect(patrols).toHaveTextContent('Off');
    expect(await control('Loot')).toBeEnabled();

    await act(async () => finishReload(stored()));

    await waitFor(() => expect(patrols).toBeEnabled());
  });

  it('sends nothing and toasts nothing when the current value is chosen', async () => {
    render(view());

    await choose('Patrols', 'Auto');

    expect(setState).not.toHaveBeenCalled();
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('saves nothing while the keyboard only moves the highlight or closes with Esc', async () => {
    const user = userEvent.setup();
    render(view());
    (await control('Patrols')).focus();

    await user.keyboard('{Enter}{ArrowDown}{ArrowDown}{Home}{End}{Escape}');

    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(setState).not.toHaveBeenCalled();
  });

  it('saves the highlighted value on Enter and keeps focus on the control', async () => {
    const user = userEvent.setup();
    render(view());
    const patrols = await control('Patrols');
    patrols.focus();

    await user.keyboard('{Enter}{ArrowDown}{Enter}');

    expect(setState).toHaveBeenCalledWith(A, 'fake-patrol', { state: 'on' });
    await waitFor(() => expect(patrols).toBeEnabled());
    expect(patrols).toHaveFocus();
  });

  it.each([
    ['returns focus to the control when it was dropped', false],
    ['does not take focus from another element', true],
  ])('after the save %s', async (_name, moved) => {
    let finish: () => void = () => undefined;
    setState.mockImplementation(() => new Promise(resolve => (finish = resolve as () => void)));
    render(
      <>
        {view()}
        <input aria-label="elsewhere" />
      </>,
    );
    await choose('Patrols', 'Off');
    const elsewhere = screen.getByRole('textbox', { name: 'elsewhere' });
    // jsdom keeps focus on a disabled button; a browser may drop it to the body.
    elsewhere.focus();
    if (!moved) elsewhere.blur();

    await act(async () => finish());

    const patrols = await control('Patrols');
    await waitFor(() => expect(patrols).toBeEnabled());
    await waitFor(() => expect(moved ? elsewhere : patrols).toHaveFocus());
  });

  it('shows a red toast and the stored state when the save fails', async () => {
    setState.mockRejectedValue(new Error('boom'));
    render(view());

    await choose('Patrols', 'Off');

    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Could not change the module',
        expect.any(String),
        undefined,
      ),
    );
    const patrols = await control('Patrols');
    await waitFor(() => expect(patrols).toBeEnabled());
    expect(patrols).toHaveTextContent('Auto');
    expect(showToast.success).not.toHaveBeenCalled();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('drops a module that left the build after a failed save', async () => {
    setState.mockRejectedValue(new Error('MODULE_UNAVAILABLE'));
    render(view());
    await control('Patrols');
    list.mockResolvedValue({ modules: stored().modules.slice(1) });

    await choose('Patrols', 'Off');

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Patrols' })).not.toBeInTheDocument(),
    );
    expect(showToast.error).toHaveBeenCalled();
  });
});

describe('states', () => {
  it('shows one announced loading placeholder while the list loads', () => {
    list.mockImplementation(never);

    render(view());

    expect(screen.getByRole('status', { name: 'Loading modules' })).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.queryByText('No modules')).not.toBeInTheDocument();
  });

  it('shows an error notice and a red toast on a load failure, and retries', async () => {
    list.mockRejectedValueOnce(new Error('down'));
    const user = userEvent.setup();
    render(view());

    expect(await screen.findByText('Could not load modules')).toBeInTheDocument();
    expect(showToast.error).toHaveBeenCalled();
    expect(screen.queryByText('No modules')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await control('Patrols')).toBeInTheDocument();
  });

  it('keeps the list when a later refetch fails', async () => {
    render(view());
    await control('Patrols');
    list.mockRejectedValue(new Error('down'));

    await act(() => queryClient.invalidateQueries({ queryKey: serverQueryKeys.modules(A) }));

    // The toast itself is the global handler's: it shows one per message and window.
    await waitFor(() =>
      expect(queryClient.getQueryState(serverQueryKeys.modules(A))?.status).toBe('error'),
    );
    expect(await control('Patrols')).toBeInTheDocument();
    expect(screen.queryByText('Could not load modules')).not.toBeInTheDocument();
  });

  it('shows the empty state for an empty response', async () => {
    list.mockResolvedValue({ modules: [] });

    render(view());

    expect(await screen.findByRole('heading', { level: 2, name: 'No modules' })).toBeVisible();
  });

  it('waits for the server list before saying there is no server', () => {
    active.value = { activeServer: null, isLoading: true };

    render(view());

    expect(screen.queryByRole('button', { name: /add dayz server/i })).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  it('offers to add a server when there is none', async () => {
    active.value = { activeServer: null, isLoading: false };
    const user = userEvent.setup();
    render(view());

    await user.click(screen.getByRole('button', { name: /add dayz server/i }));

    expect(navigate).toHaveBeenCalledWith({ to: '/settings/server' });
    expect(list).not.toHaveBeenCalled();
  });

  it.each([
    ['with a server', { activeServer: { id: A }, isLoading: false }],
    ['with no server', { activeServer: null, isLoading: false }],
  ])('shows "No modules" without a request for a build with none, %s', (_name, value) => {
    fakeModules.splice(0);
    active.value = value;

    render(view());

    expect(screen.getByRole('heading', { level: 2, name: 'No modules' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add dayz server/i })).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });
});

describe('server switch', () => {
  it('shows nothing of the previous server while the new list loads, then the new one', async () => {
    const finish = vi.fn<(value: ServerModulesResponseDto) => void>();
    const { rerender } = render(view());
    await control('Patrols');
    list.mockImplementation(() => new Promise(resolve => finish.mockImplementation(resolve)));
    active.value = { activeServer: { id: B }, isLoading: false };

    rerender(view());

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText('Detected')).not.toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith(B);

    await act(async () =>
      finish({ modules: [{ id: 'fake-patrol', state: 'off', detected: false, active: false }] }),
    );

    expect(await control('Patrols')).toHaveTextContent('Off');
  });
});
