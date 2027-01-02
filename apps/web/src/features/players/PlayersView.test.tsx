import { type ReactNode } from 'react';

import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { i18n } from '@aegis/web/core/i18n';

import {
  bodyRows,
  cell,
  filterBy,
  headers,
  mockApi,
  names,
  renderPage,
  search,
  searchBox,
} from './__fixtures__/harness';
import {
  ALPHA,
  ban,
  BRAVO,
  list,
  QUERIED_AT,
  row,
  ROWS,
  SEEN_AT,
  STEAM64,
  UID,
} from './__fixtures__/players';

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

let api: ReturnType<typeof mockApi>['api'];

const DEFAULT_HEADERS = [
  'Nickname',
  'Status',
  'Last seen',
  'Ban',
  'Whitelist',
  'Steam64 ID',
  'Actions',
];

const loaded = async () => {
  await screen.findByText('Alpha', { selector: 'bdi' });
};

beforeEach(() => {
  ({ api } = mockApi());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PlayersView table (AC-1, AC-2, AC-5)', () => {
  it('shows one table with no section tabs, the default columns and no clickable header', async () => {
    renderPage();
    await loaded();

    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'All',
      'Online',
      'Offline',
      'Banned',
      'Whitelisted',
    ]);
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(headers()).toEqual(DEFAULT_HEADERS);
    for (const header of screen.getAllByRole('columnheader')) {
      expect(within(header).queryByRole('button')).not.toBeInTheDocument();
    }
  });

  it('lists the rows in the order of the answer and counts the connected players', async () => {
    renderPage();
    await loaded();

    expect(names()).toEqual(['Alpha', 'Bravo', '—Not available', 'Delta note']);
    const time = new Date(QUERIED_AT).toLocaleTimeString(i18n.language);
    expect(screen.getByText(`Players connected: 1 · Updated ${time}`)).toBeInTheDocument();
  });

  it('shows a player who is online, banned and listed once, with all three states', async () => {
    api.getPlayers.mockResolvedValue(
      list([{ ...ALPHA, ban: ban({ reason: 'Glitching' }), whitelist: { comment: 'Squad' } }]),
    );

    renderPage();
    await loaded();

    expect(bodyRows()).toHaveLength(1);
    expect(cell('Alpha', 'Status')).toHaveTextContent('Online');
    expect(cell('Alpha', 'Ban')).toHaveTextContent('PermanentGlitching');
    expect(cell('Alpha', 'Whitelist')).toHaveTextContent('ListedSquad');
    expect(cell('Alpha', 'Steam64 ID')).toHaveTextContent(STEAM64);
  });

  it('words the status and last seen of online, lobby, offline and never-seen rows', async () => {
    api.getPlayers.mockResolvedValue(
      list([
        ALPHA,
        { ...ALPHA, key: 'l', name: 'Lobbyist', lobby: true, slot: 1 },
        BRAVO,
        row({ name: 'Ghost' }),
      ]),
    );

    renderPage();
    await loaded();

    expect(cell('Alpha', 'Status')).toHaveTextContent(/^Online$/);
    expect(cell('Alpha', 'Last seen')).toHaveTextContent('Now');
    expect(cell('Lobbyist', 'Status')).toHaveTextContent('OnlineLobby');
    expect(cell('Bravo', 'Status')).toHaveTextContent('Offline');
    expect(cell('Bravo', 'Last seen')).toHaveTextContent(
      new Date(SEEN_AT).toLocaleString(i18n.language),
    );
    expect(cell('Ghost', 'Status')).toHaveTextContent('Never seen');
    expect(cell('Ghost', 'Last seen')).toHaveTextContent('Never');
  });

  it('words a timed ban, a listing without a note and the two "no" states', async () => {
    const left = (6 * 86_400 + 23 * 3600 + 1800) * 1000;
    api.getPlayers.mockResolvedValue(
      list([
        { ...ALPHA, whitelist: { comment: '' } },
        { ...BRAVO, ban: ban({ expiresAt: new Date(Date.now() + left).toISOString() }) },
      ]),
    );

    renderPage();
    await loaded();

    expect(cell('Bravo', 'Ban')).toHaveTextContent(/^6d 23h left$/);
    expect(cell('Alpha', 'Whitelist')).toHaveTextContent(/^Listed$/);
    expect(cell('Alpha', 'Ban')).toHaveTextContent('Not banned');
    expect(cell('Bravo', 'Whitelist')).toHaveTextContent('Not listed');
    expect(within(cell('Alpha', 'Ban')).getByText('—')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows the address of an IP ban while the IP column is hidden', async () => {
    api.getPlayers.mockResolvedValue(
      list([
        row({
          key: 'ip:203.0.113.9',
          name: 'IP row',
          ip: '203.0.113.9',
          ban: ban({ target: '203.0.113.9', targetType: 'ip', reason: 'Spam' }),
        }),
      ]),
    );

    renderPage();
    await screen.findByText('IP row');

    expect(headers()).not.toContain('IP address');
    expect(cell('IP row', 'Ban')).toHaveTextContent('PermanentSpamIP 203.0.113.9');
  });

  it('says "Not available" for a missing nickname and Steam64 and raises no error', async () => {
    api.getPlayers.mockResolvedValue(list([BRAVO, row({ key: 'x', guid: 'e'.repeat(32) })]));

    renderPage();
    await screen.findByText('Bravo');

    expect(cell('Bravo', 'Steam64 ID')).toHaveTextContent('Not available');
    expect(within(bodyRows()[1] as HTMLElement).getAllByRole('cell')[0]).toHaveTextContent(
      'Not available',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders a name with markup as plain text, isolated from the rest of the row', async () => {
    const name = '<img src=x onerror=alert(1)>\u202Eabc';
    api.getPlayers.mockResolvedValue(list([{ ...ALPHA, name }]));

    const { container } = renderPage();

    expect((await screen.findByText(name)).tagName).toBe('BDI');
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('PlayersView identifies a row that has no name and no Steam64 (AC-2)', () => {
  const guid = 'e'.repeat(32);
  const banned = row({ guid, ban: ban({ target: guid }) });
  const listed = row({ key: `uid:${UID}`, uid: UID, whitelist: { comment: '' } });

  const cellOf = async (only: ReturnType<typeof row>, header: string) => {
    api.getPlayers.mockResolvedValue(list([only]));
    renderPage();
    await screen.findByRole('cell', { name: /Never seen|Offline/ });
    return within(bodyRows()[0] as HTMLElement).getAllByRole('cell')[
      headers().indexOf(header)
    ] as HTMLElement;
  };

  it('shows the GUID in the Ban cell of a never-seen GUID ban', async () => {
    expect(await cellOf(banned, 'Ban')).toHaveTextContent(`GUID ${guid}`);
  });

  it('shows the UID in the Whitelist cell of a UID-only entry without a note', async () => {
    expect(await cellOf(listed, 'Whitelist')).toHaveTextContent(`UID ${UID}`);
  });

  it.each([
    ['a name', { name: 'Echo' }],
    ['a Steam64', { steam64: STEAM64 }],
  ])('leaves the identifier out of both cells for a row with %s', async (_label, known) => {
    const both = { ...banned, uid: UID, whitelist: { comment: '' }, ...known };

    expect(await cellOf(both, 'Ban')).not.toHaveTextContent('GUID');
    expect(within(bodyRows()[0] as HTMLElement).queryByText(`UID ${UID}`)).not.toBeInTheDocument();
  });
});

describe('PlayersView filters and search (AC-3, AC-4)', () => {
  it.each([
    ['Online', ['Alpha']],
    ['Offline', ['Bravo']],
    ['Banned', ['—Not available']],
    ['Whitelisted', ['Delta note']],
  ])('shows only the matching rows under %s', async (filter, expected) => {
    renderPage();
    await loaded();

    filterBy(filter);

    expect(names()).toEqual(expected);
  });

  it.each([
    ['part of a nickname in another case', '  rAV ', ['Bravo']],
    ['a Steam64', STEAM64, ['Alpha']],
    ['a Bohemia UID in a hidden column', UID.toLowerCase(), ['Alpha']],
    ['a GUID in a hidden column', 'FFFF', ['Bravo']],
    ['an IP in a hidden column', '192.0.2.2', ['Bravo']],
    ['a ban reason', 'dup', ['—Not available']],
    ['a whitelist note', 'delta no', ['Delta note']],
  ])('finds a row by %s', async (_label, term, expected) => {
    renderPage();
    await loaded();

    search(term);

    expect(names()).toEqual(expected);
  });

  it('combines the search with the filter and keeps the text when the filter changes', async () => {
    renderPage();
    await loaded();
    search('bravo');

    filterBy('Online');

    expect(searchBox()).toHaveValue('bravo');
    expect(screen.getByRole('heading', { name: 'No matching players' })).toBeInTheDocument();
    expect(screen.getByText('Change or clear the search.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No matching players');
    filterBy('Offline');
    expect(names()).toEqual(['Bravo']);
  });

  it.each([
    ['All', 'No players yet', /Players appear here after they join the server/],
    ['Online', 'No players online', /while they are connected/],
    ['Offline', 'No offline players', /were seen and have left/],
    ['Banned', 'No banned players', /Use "Add ban"/],
    ['Whitelisted', 'No whitelisted players', /Use "Add to whitelist"/],
  ])(
    'explains an empty %s list, without the search hint, also while searching',
    async (filter, title, text) => {
      api.getPlayers.mockResolvedValue(list([]));
      renderPage();
      await screen.findByRole('heading', { name: 'No players yet' });

      filterBy(filter);
      search('zulu');

      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByText('Change or clear the search.')).not.toBeInTheDocument();
      expect(headers()).toEqual(DEFAULT_HEADERS);
    },
  );

  it('is reached by keyboard from the header actions to the table, and moves filters by arrow', async () => {
    const user = userEvent.setup();
    api.getPlayers.mockResolvedValue(list(ROWS));
    renderPage();
    await loaded();
    const stops = [
      screen.getByRole('button', { name: /refresh/i }),
      screen.getByRole('button', { name: 'Send message' }),
      screen.getByRole('button', { name: 'Add to whitelist' }),
      screen.getByRole('button', { name: 'Add ban' }),
      searchBox(),
      screen.getByRole('tab', { name: 'All' }),
    ];

    for (const stop of stops) {
      await user.tab();
      expect(stop).toHaveFocus();
    }
    await user.keyboard('{ArrowRight}');
    expect(names()).toEqual(['Alpha']);
    await user.keyboard('{End}');
    expect(names()).toEqual(['Delta note']);
    await user.keyboard('{Home}');
    expect(names()).toHaveLength(4);
    await user.tab();
    expect(screen.getByRole('button', { name: /^columns/i })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('region', { name: 'Players' })).toHaveFocus();
  });
});
