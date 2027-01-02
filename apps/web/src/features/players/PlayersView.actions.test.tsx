import type { ReactNode } from 'react';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import type { ServerPlayerRowDto } from '@aegis/api-contracts';

import { SERVER_ID } from '../maintenance/__fixtures__/servers';

import {
  chooseAction,
  fill,
  filterBy,
  menuItems,
  menuTrigger,
  mockApi,
  openMenu,
  press,
  renderPage,
  searchBox,
} from './__fixtures__/harness';
import {
  ALPHA,
  ban,
  BRAVO,
  GUID,
  list,
  OTHER_GUID,
  row,
  STEAM64,
  UID,
  unavailable,
} from './__fixtures__/players';

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));
// The page's notices link to Server Settings; there is no router here.
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

let api: ReturnType<typeof mockApi>['api'];
let toast: ReturnType<typeof mockApi>['toast'];

async function show(...rows: ServerPlayerRowDto[]) {
  api.getPlayers.mockResolvedValue(list(rows));
  renderPage();
  await screen.findByRole('button', { name: `Actions for ${rows[0]?.name}` });
}

beforeEach(() => {
  ({ api, toast } = mockApi());
});

afterEach(() => {
  vi.restoreAllMocks();
});

const listed = { whitelist: { comment: '' } };

describe('PlayersView row menu (AC-12)', () => {
  it.each([
    ['online with a GUID', ALPHA, ['Add to whitelist', 'Kick player', 'Ban player']],
    ['online without a GUID', { ...ALPHA, guid: null }, ['Add to whitelist']],
    ['offline and listed', { ...BRAVO, ...listed }, ['Remove from whitelist', 'Ban player']],
    ['banned', { ...BRAVO, ban: ban() }, ['Add to whitelist', 'Lift ban']],
    [
      'an IP ban',
      row({ name: 'IP', ip: '203.0.113.9', ban: ban({ targetType: 'ip' }) }),
      ['Lift ban'],
    ],
  ])('offers only what applies to a player %s', async (_label, player, expected) => {
    await show(player);

    openMenu(player.name ?? '');

    expect(menuItems()).toEqual(expected);
  });

  it('shows no trigger when nothing applies', async () => {
    api.getPlayers.mockResolvedValue(
      list([{ ...ALPHA, guid: null }], { whitelistAvailable: false }),
    );
    renderPage();
    await screen.findByText('Alpha');

    expect(screen.queryByRole('button', { name: /actions for/i })).not.toBeInTheDocument();
  });

  it.each([
    ['steam64', { steam64: STEAM64 }, STEAM64],
    ['guid', { guid: GUID }, GUID],
    ['ip', { ip: '203.0.113.9', ban: ban({ targetType: 'ip' }) }, '203.0.113.9'],
  ])('names the menu by the %s when there is no nickname', async (_label, known, expected) => {
    api.getPlayers.mockResolvedValue(list([row(known)]));
    renderPage();

    expect(
      await screen.findByRole('button', { name: `Actions for ${expected}` }),
    ).toBeInTheDocument();
  });

  it.each([
    ['Kick player', ALPHA, 'alertdialog', 'Kick Alpha'],
    ['Ban player', BRAVO, 'alertdialog', 'Ban Bravo'],
    ['Lift ban', { ...BRAVO, ban: ban() }, 'alertdialog', 'Lift ban?'],
    [
      'Remove from whitelist',
      { ...BRAVO, uid: UID, ...listed },
      'alertdialog',
      'Remove from whitelist?',
    ],
    ['Add to whitelist', BRAVO, 'dialog', 'Add to whitelist'],
  ] as const)(
    '%s opens a dialog, writes nothing yet, and Cancel returns focus to the row',
    async (action, player, role, title) => {
      await show(player);

      chooseAction(player.name ?? '', action);
      const dialog = screen.getByRole(role, { name: title });
      press(dialog, 'Cancel');

      expect(screen.queryByRole(role, { name: title })).not.toBeInTheDocument();
      expect(menuTrigger(player.name ?? '')).toHaveFocus();
      for (const call of Object.values(api).filter(spy => spy !== api.getPlayers)) {
        expect(call).not.toHaveBeenCalled();
      }
    },
  );

  it('opens the paste dialog for a player without an ID, with the nickname as the note', async () => {
    await show(BRAVO);

    chooseAction('Bravo', 'Add to whitelist');
    const dialog = screen.getByRole('dialog', { name: 'Add to whitelist' });

    expect(dialog).toHaveTextContent('no Steam64 ID or Bohemia UID for Bravo yet');
    expect(within(dialog).queryByRole('tab')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Note (optional // comment)')).toHaveValue('Bravo');
    fill(dialog, 'Steam64 or Bohemia UID', STEAM64);
    press(dialog, 'Add to whitelist');
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(api.addWhitelist).toHaveBeenCalledWith(SERVER_ID, {
      entries: [{ id: STEAM64, comment: 'Bravo' }],
    });
  });

  it('sends the GUID it showed when it kicks', async () => {
    await show(ALPHA);
    chooseAction('Alpha', 'Kick player');

    press(screen.getByRole('alertdialog'), 'Kick player');

    await waitFor(() =>
      expect(api.kickPlayer).toHaveBeenCalledWith(SERVER_ID, 0, { guid: GUID, reason: '' }),
    );
  });

  it('bans an offline player by GUID and refreshes the table', async () => {
    await show(BRAVO);
    chooseAction('Bravo', 'Ban player');
    api.getPlayers.mockResolvedValue(
      list([{ ...BRAVO, ban: ban({ target: OTHER_GUID, reason: 'Raid' }) }]),
    );

    const dialog = screen.getByRole('alertdialog', { name: 'Ban Bravo' });
    fill(dialog, 'Reason (optional)', 'Raid');
    press(dialog, 'Ban player');

    expect(await screen.findByText('Permanent')).toBeInTheDocument();
    expect(api.addBan).toHaveBeenCalledWith(SERVER_ID, {
      target: OTHER_GUID,
      durationMinutes: 1_440,
      reason: 'Raid',
    });
    expect(api.banPlayer).not.toHaveBeenCalled();
  });
});

describe('PlayersView direct "Add to whitelist" (AC-12, AC-16)', () => {
  it.each([
    ['the Steam64', { steam64: STEAM64, uid: UID }, STEAM64],
    ['the UID without a Steam64', { uid: UID }, UID],
  ])('writes %s at once, with a clean one-line note', async (_label, ids, id) => {
    const name = `Line\nbreak ${'x'.repeat(130)}`;
    api.getPlayers.mockResolvedValue(list([row({ ...ids, name, guid: GUID })]));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /actions for/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to whitelist' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.addWhitelist).toHaveBeenCalledWith(SERVER_ID, {
      entries: [{ id, comment: `Line break ${'x'.repeat(109)}` }],
    });
    await waitFor(() => expect(api.getPlayers).toHaveBeenCalledTimes(2));
  });

  it('writes an empty note for a row without a nickname', async () => {
    api.getPlayers.mockResolvedValue(list([row({ steam64: STEAM64 })]));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: `Actions for ${STEAM64}` }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to whitelist' }));

    await waitFor(() =>
      expect(api.addWhitelist).toHaveBeenCalledWith(SERVER_ID, {
        entries: [{ id: STEAM64, comment: '' }],
      }),
    );
  });

  it('disables the trigger while writing, then raises a red toast on failure', async () => {
    let fail: (reason: unknown) => void = vi.fn();
    api.addWhitelist.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)));
    await show(ALPHA);

    chooseAction('Alpha', 'Add to whitelist');
    await waitFor(() => expect(menuTrigger('Alpha')).toBeDisabled());
    fail(new ApiError('boom', 500));

    await waitFor(() => expect(menuTrigger('Alpha')).toBeEnabled());
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('PlayersView focus and header actions (AC-14)', () => {
  it.each([
    ['Add ban', 'Add ban'],
    ['Add to whitelist', 'Add to whitelist'],
  ])('opens "%s" from the header and gives focus back', async (name, title) => {
    await show(ALPHA);
    const opener = screen.getByRole('button', { name });
    opener.focus();

    fireEvent.click(opener);
    press(screen.getByRole('dialog', { name: title }), 'Cancel');

    expect(opener).toHaveFocus();
  });

  it.each([
    ['Lift ban', 'Banned', { ...BRAVO, ban: ban() }, 'Lift ban'],
    ['Remove from whitelist', 'Whitelisted', { ...BRAVO, uid: UID, ...listed }, 'Remove'],
  ])(
    'moves focus to the search field when "%s" removes the row',
    async (action, filter, player, confirm) => {
      await show(player);
      filterBy(filter);
      chooseAction('Bravo', action);
      api.getPlayers.mockResolvedValue(list([BRAVO]));

      press(screen.getByRole('alertdialog'), confirm);

      await waitFor(() => expect(searchBox()).toHaveFocus());
      expect(toast.success).toHaveBeenCalledTimes(1);
    },
  );

  it('closes the dialog and moves focus to the search field when the player is gone', async () => {
    api.kickPlayer.mockRejectedValue(
      new ApiError('gone', 409, { errorCode: 'PLAYER_NOT_IN_SLOT' }),
    );
    await show(ALPHA);
    chooseAction('Alpha', 'Kick player');
    api.getPlayers.mockResolvedValue(list([]));
    const dialog = screen.getByRole('alertdialog', { name: 'Kick Alpha' });
    fill(dialog, 'Reason (optional)', 'AFK');

    press(dialog, 'Kick player');

    await waitFor(() => expect(searchBox()).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});

describe('PlayersView send message button (DSM-00196)', () => {
  const button = () => screen.getByRole('button', { name: 'Send message' });
  const NOT_RUNNING = 'The server is not running.';
  const NO_RCON = 'No usable RCON password. Set it in Server Settings while the server is stopped.';

  async function expectInert(reason: string) {
    const user = userEvent.setup();
    await waitFor(() => expect(button()).toHaveAttribute('aria-disabled', 'true'));
    expect(button()).toBeEnabled();
    expect(button()).toHaveAccessibleDescription(reason);

    await user.click(button());
    button().focus();
    await user.keyboard('{Enter} ');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.broadcast).not.toHaveBeenCalled();
  }

  it('sits between Refresh and Add to whitelist', async () => {
    await show(ALPHA);

    const names = screen.getAllByRole('button').map(b => b.textContent);
    const from = names.indexOf('Refresh');

    expect(names.slice(from, from + 4)).toEqual([
      'Refresh',
      'Send message',
      'Add to whitelist',
      'Add ban',
    ]);
  });

  it.each(['stopped', 'starting'] as const)(
    'is inert and says why on a %s server',
    async status => {
      api.getPlayers.mockResolvedValue(unavailable('not-running'));
      renderPage(status);

      await expectInert(NOT_RUNNING);
    },
  );

  it.each(['not-configured', 'secret-unavailable'] as const)(
    'is inert and says why when the reason is %s',
    async reason => {
      api.getPlayers.mockResolvedValue(unavailable(reason));
      renderPage();

      await expectInert(NO_RCON);
    },
  );

  it('shows the reason in a tooltip on keyboard focus', async () => {
    api.getPlayers.mockResolvedValue(unavailable('not-running'));
    renderPage('stopped');
    await waitFor(() => expect(button()).toHaveAttribute('aria-disabled', 'true'));

    fireEvent.focus(button());

    expect(await screen.findByRole('tooltip')).toHaveTextContent(NOT_RUNNING);
  });

  it.each(['login-failed', 'unreachable', 'timeout'] as const)(
    'stays enabled when the reason is %s',
    async reason => {
      api.getPlayers.mockResolvedValue(unavailable(reason));
      renderPage();
      await screen.findByText('Bravo');

      expect(button()).not.toHaveAttribute('aria-disabled');
    },
  );

  it('is enabled while the first player list is loading', () => {
    api.getPlayers.mockImplementation(() => new Promise(() => undefined));
    renderPage();

    expect(button()).not.toHaveAttribute('aria-disabled');
  });

  it('opens the dialog with no players, sends, and returns focus to the button', async () => {
    const user = userEvent.setup();
    api.getPlayers.mockResolvedValue(list([]));
    renderPage();
    await waitFor(() => expect(api.getPlayers).toHaveBeenCalled());

    await user.click(button());
    const dialog = screen.getByRole('dialog');
    fill(dialog, 'Message', 'Hi');
    press(dialog, 'Send message');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.broadcast).toHaveBeenCalledWith(SERVER_ID, { message: 'Hi' });
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(button()).toHaveFocus();
  });
});
