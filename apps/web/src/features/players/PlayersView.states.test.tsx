import { type ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import type { ServerPlayersDto, ServerStatus } from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core/i18n';

import { OTHER_SERVER_ID, serverSummary } from '../maintenance/__fixtures__/servers';

import {
  cell,
  filterBy,
  mockApi,
  mockServers,
  names,
  newClient,
  openMenu,
  pageTree,
  renderPage,
  search,
  searchBox,
} from './__fixtures__/harness';
import { ALPHA, BRAVO, list, QUERIED_AT, row, ROWS, unavailable } from './__fixtures__/players';

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('../server-settings', () => ({
  CreateServerModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? <button onClick={onClose}>close modal</button> : null,
}));

let api: ReturnType<typeof mockApi>['api'];
let toast: ReturnType<typeof mockApi>['toast'];

/** Moves the clock, then lets the answer reach the page (TanStack notifies on a 0 ms timer). */
const tick = async (ms = 0) => {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await act(() => vi.advanceTimersByTimeAsync(10));
};

const open = async (status: ServerStatus = 'running') => {
  const view = renderPage(status);
  await tick();
  return view;
};

const time = () => new Date(QUERIED_AT).toLocaleTimeString(i18n.language);
const refresh = () => screen.getByRole('button', { name: /refresh/i });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  ({ api, toast } = mockApi());
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await i18n.changeLanguage('en-US');
});

describe('PlayersView live list states (AC-19, AC-20)', () => {
  it('shows skeleton rows on the first load', async () => {
    api.getPlayers.mockImplementation(() => new Promise(() => undefined));

    const { container } = await open();

    expect(container.querySelector('tbody')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('No players yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['not-configured', 'RCON password is not set', /set a BattlEye RCON password/, true],
    ['secret-unavailable', 'The stored RCON password cannot be read', /enter the password/, true],
    ['login-failed', 'BattlEye rejected the RCON password', /Restart the server/, true],
    ['unreachable', 'BattlEye RCON is unreachable', /Check the RCON port and bind IP/, true],
    ['timeout', 'BattlEye RCON did not answer', /also still be loading/, true],
    ['bad-response', 'Unexpected answer from RCON', /could not read the player list/, false],
  ] as const)('explains %s and still shows the stored rows', async (reason, title, text, link) => {
    api.getPlayers.mockResolvedValue(unavailable(reason));

    await open();

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(text)).toHaveTextContent(/Live status is unknown\. Stored players/);
    expect(names()).toEqual(['Bravo']);
    expect(screen.queryByText(/Players connected:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open server settings' }) !== null).toBe(link);
  });

  it.each([
    ['stopped', 'Server is not running'],
    ['starting', 'Server is starting'],
  ] as const)('shows nobody online and keeps the file actions while %s', async (status, title) => {
    api.getPlayers.mockResolvedValue(list([ALPHA]));

    await open(status);

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(cell('Alpha', 'Status')).toHaveTextContent('Offline');
    expect(screen.queryByText(/Players connected:/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add ban' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Add to whitelist' })).toBeEnabled();
    openMenu('Alpha');
    expect(screen.queryByRole('menuitem', { name: 'Kick player' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ban player' })).toBeInTheDocument();
  });

  it('says that live status is unknown under Online when nobody can be told apart', async () => {
    api.getPlayers.mockResolvedValue(unavailable('timeout'));
    await open();

    filterBy('Online');

    expect(screen.getByRole('heading', { name: 'Live status is unknown' })).toBeInTheDocument();
    expect(screen.getByText('Aegis cannot tell who is online right now.')).toBeInTheDocument();
  });

  it('keeps the earlier list, marked as not updated, when a request fails, without a toast', async () => {
    await open();
    api.getPlayers.mockRejectedValue(new ApiError('boom', 500));

    await tick(15_000);

    expect(screen.getByRole('alert')).toHaveTextContent('The player list was not updated');
    expect(screen.getByRole('alert')).toHaveTextContent(`as of ${time()}`);
    expect(names()).toHaveLength(4);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('shows a steady load error without a table, keeping the header actions and toolbar', async () => {
    api.getPlayers.mockRejectedValue(new ApiError('boom', 500));
    await open();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not load the player list');

    api.getPlayers.mockImplementation(() => new Promise(() => undefined));
    await tick(15_000);

    expect(screen.getByRole('alert')).toBe(alert);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(searchBox()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add ban' })).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('PlayersView unreadable files and whitelist switch (AC-20)', () => {
  it.each([
    {
      flags: { bansAvailable: false },
      notice: 'Could not load bans',
      column: 'Ban',
      filter: 'Banned',
      empty: 'Bans are unknown',
      absent: ['Ban player', 'Lift ban'],
      present: 'Add to whitelist',
    },
    {
      flags: { whitelistAvailable: false },
      notice: 'Could not load whitelist',
      column: 'Whitelist',
      filter: 'Whitelisted',
      empty: 'Whitelist is unknown',
      absent: ['Add to whitelist', 'Remove from whitelist'],
      present: 'Ban player',
    },
  ])('reads "$column" as unknown, not as none', async c => {
    api.getPlayers.mockResolvedValue(list([ALPHA], c.flags));
    await open();

    expect(screen.getByRole('alert')).toHaveTextContent(c.notice);
    expect(cell('Alpha', c.column)).toHaveTextContent(/^Unknown$/);
    openMenu('Alpha');
    for (const name of c.absent) {
      expect(screen.queryByRole('menuitem', { name })).not.toBeInTheDocument();
    }
    expect(screen.getByRole('menuitem', { name: c.present })).toBeInTheDocument();
    filterBy(c.filter);
    expect(screen.getByRole('heading', { name: c.empty })).toBeInTheDocument();
  });

  const listed = row({ name: 'Listed one', whitelist: { comment: '' } });
  const DISABLED = 'Whitelist is not enabled in serverDZ.cfg';

  it.each([
    ['entries exist and it is off', [listed], false, true],
    ['there are no entries', [BRAVO], false, false],
    ['it is on', [listed], true, false],
    ['the setting is unknown', [listed], null, false],
  ])('shows the "not enabled" notice only when %s', async (_label, rows, enabled, shown) => {
    api.getPlayers.mockResolvedValue(list(rows, { whitelistEnabled: enabled }));

    await open();

    expect(screen.queryByText(DISABLED) !== null).toBe(shown);
    expect(screen.queryByRole('link', { name: 'Open server settings' }) !== null).toBe(shown);
  });

  it('shows the notice for an empty whitelist once Whitelisted is selected', async () => {
    api.getPlayers.mockResolvedValue(list([BRAVO], { whitelistEnabled: false }));
    await open();

    filterBy('Whitelisted');

    expect(screen.getByText(DISABLED)).toBeInTheDocument();
  });

  it('explains the states in Ukrainian, with "Ніколи" for a never-seen player', async () => {
    await i18n.changeLanguage('uk-UA');
    api.getPlayers.mockResolvedValue(unavailable('timeout', [row({ name: 'Ghost' })]));

    await open();

    expect(screen.getByRole('heading', { level: 1, name: 'Гравці' })).toBeInTheDocument();
    expect(screen.getByText('BattlEye RCON не відповідає')).toBeInTheDocument();
    expect(cell('Ghost', 'Статус')).toHaveTextContent('Не бачили');
    expect(cell('Ghost', 'Востаннє в мережі')).toHaveTextContent('Ніколи');
  });
});

describe('PlayersView refresh and server switch (NFR-7)', () => {
  it('requests the list every 15 s and stops after the page is left', async () => {
    const view = await open();
    expect(api.getPlayers).toHaveBeenCalledTimes(1);

    await tick(15_000);
    expect(api.getPlayers).toHaveBeenCalledTimes(2);

    view.unmount();
    await tick(60_000);
    expect(api.getPlayers).toHaveBeenCalledTimes(2);
  });

  it('does not start a second request while Refresh runs', async () => {
    await open();
    let finish: (value: ServerPlayersDto) => void = vi.fn();
    api.getPlayers.mockImplementation(() => new Promise(resolve => (finish = resolve)));

    fireEvent.click(refresh());
    await tick();
    expect(refresh()).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(refresh());

    expect(api.getPlayers).toHaveBeenCalledTimes(2);
    finish(list());
    await tick();
    expect(refresh()).not.toHaveAttribute('aria-busy');
  });

  it('keeps search, filter and an open dialog across a poll', async () => {
    await open();
    search('alp');
    filterBy('Online');
    fireEvent.click(screen.getByRole('button', { name: 'Add ban' }));

    await tick(15_000);

    expect(screen.getByRole('dialog', { name: 'Add ban' })).toBeInTheDocument();
    expect(searchBox()).toHaveValue('alp');
    expect(screen.getByRole('tab', { name: 'Online', hidden: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('carries no rows, search, filter or dialog over to another server', async () => {
    mockServers(serverSummary({ status: 'running' }));
    api.getPlayers.mockResolvedValue(list(ROWS));
    const client = newClient();
    const view = render(pageTree(client));
    await tick();
    search('alp');
    filterBy('Online');
    fireEvent.click(screen.getByRole('button', { name: 'Add ban' }));
    api.getPlayers.mockImplementation(() => new Promise(() => undefined));

    mockServers(serverSummary({ id: OTHER_SERVER_ID, name: 'Other', status: 'running' }));
    view.rerender(pageTree(client));

    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(searchBox()).toHaveValue('');
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(api.getPlayers).toHaveBeenLastCalledWith(OTHER_SERVER_ID);
  });

  it('offers to add a server when none is registered', () => {
    mockServers(null);
    render(pageTree(newClient()));

    fireEvent.click(screen.getByRole('button', { name: /add dayz server/i }));
    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

    expect(screen.queryByRole('button', { name: 'close modal' })).not.toBeInTheDocument();
    expect(api.getPlayers).not.toHaveBeenCalled();
  });

  it('says that the server list could not be loaded', () => {
    mockServers(null, { error: new Error('down') });
    render(pageTree(newClient()));

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load servers');
  });
});
