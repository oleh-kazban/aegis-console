import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OTHER_SERVER_ID, serverSummary } from '../maintenance/__fixtures__/servers';

import { cell, headers, mockApi, mockServers, renderPage } from './__fixtures__/harness';
import { ALPHA, BRAVO, GUID, list, UID } from './__fixtures__/players';

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));

const KEY = 'dsm.players.table.columns';
const DEFAULT = ['Nickname', 'Status', 'Last seen', 'Ban', 'Whitelist', 'Steam64 ID', 'Actions'];
const ALL = [
  'Nickname',
  'Status',
  'Last seen',
  'Ban',
  'Whitelist',
  'Steam64 ID',
  'Bohemia UID',
  'BattlEye GUID',
  'IP address',
  'Ping (ms)',
  'RCON ID',
  'Actions',
];

const loaded = async () => {
  await screen.findByText('Alpha', { selector: 'bdi' });
};
const trigger = () => screen.getByRole('button', { name: /^columns/i });
const panel = () => screen.getByRole('dialog', { name: 'Toggle column visibility' });
const box = (name: string) => within(panel()).getByRole('checkbox', { name });
const button = (name: string) => within(panel()).getByRole('button', { name });

beforeEach(() => {
  const { api } = mockApi();
  api.getPlayers.mockResolvedValue(list([ALPHA, BRAVO]));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PlayersView column configurator (AC-6)', () => {
  it('offers all twelve columns, with Nickname and Actions locked', async () => {
    renderPage();
    await loaded();

    fireEvent.click(trigger());

    expect(within(panel()).getAllByRole('checkbox')).toHaveLength(12);
    expect(box('Nickname')).toBeDisabled();
    expect(box('Actions')).toBeDisabled();
    expect(box('Status')).toBeEnabled();
  });

  it('shows the hidden identifiers, and no slot or ping for an offline player', async () => {
    renderPage();
    await loaded();
    fireEvent.click(trigger());

    fireEvent.click(button('Show all'));

    expect(headers()).toEqual(ALL);
    expect(cell('Alpha', 'Bohemia UID')).toHaveTextContent(UID);
    expect(cell('Alpha', 'BattlEye GUID')).toHaveTextContent(GUID);
    expect(cell('Alpha', 'IP address')).toHaveTextContent('192.0.2.1');
    expect(cell('Alpha', 'Ping (ms)')).toHaveTextContent('40');
    expect(cell('Alpha', 'RCON ID')).toHaveTextContent('0');
    expect(cell('Bravo', 'Ping (ms)')).toHaveTextContent('Not available');
    expect(cell('Bravo', 'RCON ID')).toHaveTextContent('Not available');
    expect(cell('Bravo', 'Bohemia UID')).toHaveTextContent('Not available');
  });

  it('keeps the choice after a reload and applies it to every server', async () => {
    const first = renderPage();
    await loaded();
    fireEvent.click(trigger());
    fireEvent.click(box('Bohemia UID'));
    fireEvent.click(box('Status'));
    const chosen = headers();
    first.unmount();

    mockServers(serverSummary({ id: OTHER_SERVER_ID, status: 'running' }));
    renderPage();
    await loaded();

    expect(headers()).toEqual(chosen);
    expect(headers()).toContain('Bohemia UID');
    expect(headers()).not.toContain('Status');
    expect(window.localStorage.getItem(KEY)).toContain('uid');
  });

  it('returns to the default columns on reset', async () => {
    renderPage();
    await loaded();
    fireEvent.click(trigger());
    fireEvent.click(button('Show all'));

    fireEvent.click(button('Reset to default'));

    expect(headers()).toEqual(DEFAULT);
  });

  it('works by keyboard: opens on the search field, reorders, and Esc returns to the trigger', async () => {
    const user = userEvent.setup();
    renderPage();
    await loaded();

    trigger().focus();
    await user.keyboard('{Enter}');
    expect(within(panel()).getByRole('textbox', { name: 'Search columns' })).toHaveFocus();
    button('Reorder Status column').focus();
    await user.keyboard('{ArrowDown}');

    expect(headers().slice(0, 3)).toEqual(['Nickname', 'Last seen', 'Status']);
    expect(within(panel()).getByRole('status')).toHaveTextContent('Moved Status to position 3');
    await user.keyboard('{Escape}');
    expect(trigger()).toHaveFocus();
  });

  it.each([
    ['is not JSON', '{oops', DEFAULT],
    ['is not a list', '{"a":1}', DEFAULT],
    [
      'has unknown and duplicate ids and hides a locked column',
      JSON.stringify([
        { id: 'gone', isVisible: true },
        { id: 'status', isVisible: false },
        { id: 'status', isVisible: true },
        { id: 'nickname', isVisible: false },
      ]),
      DEFAULT.filter(header => header !== 'Status'),
    ],
  ])('gives a usable table when the saved value %s', async (_label, saved, expected) => {
    window.localStorage.setItem(KEY, saved);

    renderPage();
    await loaded();

    expect([...headers()].sort()).toEqual([...expected].sort());
    expect(headers().at(-1)).toBe('Actions');
  });
});
