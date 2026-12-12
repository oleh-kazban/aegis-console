import { type ReactNode } from 'react';

import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { ServerPlayersDto, ServerStatus, ServerSummaryDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { useActiveServer } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import { createQueryClient } from '../../core/query/query-client';
import { createQueryErrorHandler } from '../../core/query/query-error-handler';
import { OTHER_SERVER_ID, serverSummary } from '../maintenance/__fixtures__/servers';

import { GUID, list, player, QUERIED_AT } from './__fixtures__/players';
import { PlayersView } from './PlayersView';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: { ...actual.apiClient.servers, getPlayers: vi.fn() },
    },
  };
});
vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));
vi.mock('../server-settings', () => ({
  CreateServerModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? <button onClick={onClose}>close modal</button> : null,
}));

const getPlayers = vi.mocked(apiClient.servers.getPlayers);

let client: QueryClient;

function mockServers(server: ServerSummaryDto | null, extra = {}) {
  vi.mocked(useActiveServer).mockReturnValue({
    servers: server ? [server] : [],
    activeServer: server,
    activeServerId: server?.id ?? null,
    setActiveServerId: vi.fn(),
    isLoading: false,
    error: null,
    ...extra,
  });
}

const ui = () => (
  <QueryClientProvider client={client}>
    <PlayersView />
  </QueryClientProvider>
);

/** Moves the clock, then lets the answer reach the page (TanStack notifies on a 0 ms timer). */
const tick = async (ms = 0) => {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await act(() => vi.advanceTimersByTimeAsync(10));
};

async function renderPage(status: ServerStatus = 'running') {
  mockServers(serverSummary({ status }));
  const view = render(ui());
  await tick();
  return view;
}

const bodyRows = () => screen.queryAllByRole('row').slice(1);
const names = () => bodyRows().map(row => within(row).getAllByRole('cell')[0]?.textContent);
const search = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Search players' }), { target: { value } });
const refresh = () => screen.getByRole('button', { name: /refresh/i });
const time = () => new Date(QUERIED_AT).toLocaleTimeString(i18n.language);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  client = createQueryClient(createQueryErrorHandler());
  client.setDefaultOptions({ queries: { retry: false } });
  vi.spyOn(showToast, 'error').mockReturnValue('toast');
  getPlayers.mockReset();
  getPlayers.mockResolvedValue(list());
});

afterEach(async () => {
  client.clear();
  vi.useRealTimers();
  await i18n.changeLanguage('en-US');
});

describe('PlayersView list and search', () => {
  it('shows a read-only table of name, GUID, IP and ping by slot, with the player count', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Players' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Connected players' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map(th => th.textContent)).toEqual([
      'Name',
      'GUID',
      'IP address',
      'Ping (ms)',
    ]);
    expect(names()).toEqual(['Alpha', 'Bravo', 'CharlieLobby']);
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toEqual([]);
    expect(within(screen.getByRole('table')).queryAllByRole('link')).toEqual([]);
    expect(within(bodyRows()[0] as HTMLElement).getByText(GUID)).toBeInTheDocument();
    expect(within(bodyRows()[0] as HTMLElement).getByText('192.0.2.1')).toBeInTheDocument();
    expect(within(bodyRows()[0] as HTMLElement).getByText('40')).toBeInTheDocument();
    expect(screen.getByText(`Players connected: 3 · Updated ${time()}`)).toBeInTheDocument();
  });

  it('shows a readable dash for a missing GUID or ping and a Lobby tag on lobby players', async () => {
    await renderPage();
    const lobbyRow = within(bodyRows()[2] as HTMLElement);

    expect(lobbyRow.getAllByText('—')).toHaveLength(2);
    expect(lobbyRow.getAllByText('Not available')).toHaveLength(2);
    expect(screen.getAllByText('Lobby')).toHaveLength(1);
  });

  it('renders a name with markup as plain text, isolated from the rest of the row', async () => {
    const name = '<img src=x onerror=alert(1)>‮abc';
    getPlayers.mockResolvedValue(list([player(0, name)]));

    const { container } = await renderPage();

    expect(screen.getByText(name).tagName).toBe('BDI');
    expect(container.querySelector('img')).toBeNull();
  });

  it.each([
    ['part of a name in another case', 'RAV', ['Bravo']],
    ['part of a GUID in another case', 'FFFF', ['Bravo']],
    ['text with surrounding spaces', '  alpha ', ['Alpha']],
  ])('filters by %s and keeps the total count', async (_label, term, expected) => {
    await renderPage();

    search(term);

    expect(names()).toEqual(expected);
    expect(screen.getByText(/Players connected: 3/)).toBeInTheDocument();
  });

  it('says that no player matches, which differs from no players connected', async () => {
    await renderPage();

    search('zulu');

    expect(screen.getByRole('heading', { name: 'No matching players' })).toBeInTheDocument();
    expect(screen.queryByText('No players connected')).not.toBeInTheDocument();
    search('');
    expect(names()).toHaveLength(3);
  });

  it('is reached by keyboard in the order Refresh, search, table', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderPage();

    await user.tab();
    expect(refresh()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Search players' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('region', { name: 'Connected players' })).toHaveFocus();
  });

  it('shows the empty state with no registered server', async () => {
    mockServers(null);
    render(ui());

    expect(screen.getByRole('heading', { level: 1, name: 'Players' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add dayz server/i }));
    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));
    expect(screen.queryByRole('button', { name: 'close modal' })).not.toBeInTheDocument();
    expect(getPlayers).not.toHaveBeenCalled();
  });

  it('says that the server list could not be loaded', () => {
    mockServers(null, { error: new Error('down') });
    render(ui());

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load servers');
  });
});

describe('PlayersView refresh', () => {
  it('requests the list every 15 s and stops after the page is left', async () => {
    const view = await renderPage();
    expect(getPlayers).toHaveBeenCalledTimes(1);

    await tick(14_000);
    expect(getPlayers).toHaveBeenCalledTimes(1);
    await tick(1_000);
    expect(getPlayers).toHaveBeenCalledTimes(2);
    await tick(15_000);
    expect(getPlayers).toHaveBeenCalledTimes(3);

    view.unmount();
    await tick(60_000);
    expect(getPlayers).toHaveBeenCalledTimes(3);
  });

  it('shows progress on Refresh and does not start a second request while one runs', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderPage();
    let finish: (value: ServerPlayersDto) => void = vi.fn();
    getPlayers.mockImplementation(() => new Promise(resolve => (finish = resolve)));

    refresh().focus();
    await user.keyboard('{Enter}');
    await tick();
    expect(refresh()).toHaveAttribute('aria-busy', 'true');
    await user.keyboard('{Enter}');
    await user.keyboard(' ');

    expect(getPlayers).toHaveBeenCalledTimes(2);
    expect(refresh()).toHaveFocus();
    finish(list());
    await tick();
    expect(refresh()).not.toHaveAttribute('aria-busy');
  });

  it('keeps the search text across a refresh', async () => {
    await renderPage();
    search('alp');

    await tick(15_000);

    expect(screen.getByRole('textbox', { name: 'Search players' })).toHaveValue('alp');
    expect(names()).toEqual(['Alpha']);
  });

  it('never shows the previous server’s players, count or search after a switch', async () => {
    const view = await renderPage();
    search('alp');
    getPlayers.mockImplementation(() => new Promise(() => undefined));

    mockServers(serverSummary({ id: OTHER_SERVER_ID, name: 'Other', status: 'running' }));
    view.rerender(ui());

    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.queryByText(/Players connected:/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search players' })).toHaveValue('');
    expect(getPlayers).toHaveBeenLastCalledWith(OTHER_SERVER_ID);
  });

  it('does not show an old list on return to the page', async () => {
    const view = await renderPage();
    view.unmount();
    await tick(10);
    getPlayers.mockImplementation(() => new Promise(() => undefined));

    render(ui());

    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.getByText('Loading')).toBeInTheDocument();
  });
});

describe('PlayersView states', () => {
  it('shows a loading table on the first load', async () => {
    getPlayers.mockImplementation(() => new Promise(() => undefined));

    await renderPage();

    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(screen.queryByText('No players connected')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says that no players are connected, with a zero count and no notice', async () => {
    getPlayers.mockResolvedValue(list([]));

    await renderPage();

    expect(screen.getByRole('heading', { name: 'No players connected' })).toBeInTheDocument();
    expect(screen.getByText(/Players connected: 0/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Unexpected answer from RCON')).not.toBeInTheDocument();
  });

  it.each([
    ['not-running', 'Server is not running', /available while the server is running/, false],
    ['not-configured', 'RCON password is not set', /set a BattlEye RCON password/, true],
    ['secret-unavailable', 'The stored RCON password cannot be read', /enter the password/, true],
    ['login-failed', 'BattlEye rejected the RCON password', /Restart the server/, true],
    ['unreachable', 'BattlEye RCON is unreachable', /Check the RCON port and bind IP/, true],
    [
      'timeout',
      'BattlEye RCON did not answer',
      /Check the RCON port and bind IP.*may also still be loading/,
      true,
    ],
    ['bad-response', 'Unexpected answer from RCON', /could not read the player list/, false],
  ] as const)('explains %s and shows no rows or count', async (reason, title, text, hasLink) => {
    getPlayers.mockResolvedValue({ available: false, reason });

    await renderPage();

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(/Players connected:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open server settings' }) !== null).toBe(hasLink);
  });

  it('explains a reason in the UI language', async () => {
    await i18n.changeLanguage('uk-UA');
    getPlayers.mockResolvedValue({ available: false, reason: 'timeout' });

    await renderPage();

    expect(screen.getByText('BattlEye RCON не відповідає')).toBeInTheDocument();
    expect(screen.getByText(/Перевірте порт і IP прив’язки RCON/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Гравці' })).toBeInTheDocument();
  });

  it('says that the server is starting', async () => {
    getPlayers.mockResolvedValue({ available: false, reason: 'not-running' });

    await renderPage('starting');

    expect(screen.getByText('Server is starting')).toBeInTheDocument();
  });

  it('removes the rows as soon as the server leaves running', async () => {
    const view = await renderPage();

    mockServers(serverSummary({ status: 'stopping' }));
    view.rerender(ui());

    expect(screen.getByText('Server is not running')).toBeInTheDocument();
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('drops the old rows when the next answer is unavailable, and recovers', async () => {
    await renderPage();
    getPlayers.mockResolvedValue({ available: false, reason: 'timeout' });

    await tick(15_000);
    expect(screen.getByText('BattlEye RCON did not answer')).toBeInTheDocument();
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();

    getPlayers.mockResolvedValue(list());
    await tick(15_000);
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('BattlEye RCON did not answer')).not.toBeInTheDocument();
  });

  it('keeps the earlier list, marked as not updated, when a request fails, without a toast', async () => {
    await renderPage();
    getPlayers.mockRejectedValue(new ApiError('boom', 500));

    await tick(15_000);
    fireEvent.click(refresh());
    await tick();

    expect(screen.getByRole('alert')).toHaveTextContent('The player list was not updated');
    expect(screen.getByRole('alert')).toHaveTextContent(`as of ${time()}`);
    expect(names()).toHaveLength(3);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('shows a steady load error, without a table or toast, while the first request keeps failing', async () => {
    getPlayers.mockRejectedValue(new ApiError('boom', 500));
    await renderPage();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not load the player list');

    getPlayers.mockImplementation(() => new Promise(() => undefined));
    await tick(15_000);

    expect(screen.getByRole('alert')).toBe(alert);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('replaces a reason notice with the load error when the request then fails', async () => {
    getPlayers.mockResolvedValue({ available: false, reason: 'timeout' });
    await renderPage();
    getPlayers.mockRejectedValue(new ApiError('boom', 500));

    await tick(15_000);

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the player list');
    expect(screen.queryByText('BattlEye RCON did not answer')).not.toBeInTheDocument();
  });
});
