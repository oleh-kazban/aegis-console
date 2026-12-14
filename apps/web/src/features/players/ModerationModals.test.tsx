import { type ReactElement } from 'react';

import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import type { BanReloadDto } from '@aegis/api-contracts';
import { serverQueryKeys } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import { UnsavedChangesScope } from '../../core/forms/UnsavedChangesProvider';
import { SERVER_ID } from '../maintenance/__fixtures__/servers';

import { fill, mockApi, newClient, press } from './__fixtures__/harness';
import { GUID } from './__fixtures__/players';
import {
  BanModal,
  KickPlayerModal,
  LiftBanConfirmation,
  RemoveWhitelistConfirmation,
} from './ModerationModals';

let api: ReturnType<typeof mockApi>['api'];
let toast: ReturnType<typeof mockApi>['toast'];
let onClose: () => void;
let invalidate: ReturnType<typeof vi.spyOn>;

function show(ui: ReactElement) {
  const client = newClient();
  invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <UnsavedChangesScope>{ui}</UnsavedChangesScope>
    </QueryClientProvider>,
  );
  return document.querySelector('dialog') as HTMLDialogElement;
}

const player = { slot: 3, guid: GUID, name: 'Alpha' };
const kick = () => show(<KickPlayerModal serverId={SERVER_ID} player={player} onClose={onClose} />);
const banOnline = () => show(<BanModal serverId={SERVER_ID} player={player} onClose={onClose} />);
const banOffline = () =>
  show(<BanModal serverId={SERVER_ID} player={{ ...player, slot: null }} onClose={onClose} />);
const addBan = () => show(<BanModal serverId={SERVER_ID} onClose={onClose} />);
const lift = (name = 'Alpha') =>
  show(<LiftBanConfirmation serverId={SERVER_ID} target={GUID} name={name} onClose={onClose} />);
const remove = () =>
  show(
    <RemoveWhitelistConfirmation
      serverId={SERVER_ID}
      playerId="76561198000000001"
      name="Alpha"
      onClose={onClose}
    />,
  );

const TARGET_LABEL = 'BattlEye GUID or IPv4 address';
const REASON = 'Reason (optional)';
const gone = () => new ApiError('gone', 409, { errorCode: 'PLAYER_NOT_IN_SLOT' });
const invalidField = () =>
  new ApiError('invalid', 400, {
    errorCode: 'VALIDATION_FAILED',
    fieldErrors: { reason: { code: 'INVALID_FORMAT', message: 'Raw server text' } },
  });

const closed = () => waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
const refreshed = () =>
  expect(invalidate).toHaveBeenCalledWith({ queryKey: serverQueryKeys.players(SERVER_ID) });

beforeEach(() => {
  ({ api, toast } = mockApi());
  onClose = vi.fn<() => void>();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage('en-US');
});

describe('kick and live ban (AC-13, AC-16)', () => {
  it.each([
    ['kick', kick, 'Kick player', 'Alpha was kicked from the server.'],
    ['ban', banOnline, 'Ban player', 'Alpha was banned.'],
  ])('%s sends the slot and GUID, then toasts, refreshes and closes', async (_k, open, ok, msg) => {
    const dialog = open();
    fill(dialog, REASON, 'AFK');

    press(dialog, ok);
    await closed();

    expect(toast.success).toHaveBeenCalledWith(expect.any(String), msg, undefined);
    refreshed();
    const call = vi.mocked(ok === 'Kick player' ? api.kickPlayer : api.banPlayer).mock.calls[0];
    expect(call).toEqual([
      SERVER_ID,
      3,
      ok === 'Kick player'
        ? { guid: GUID, reason: 'AFK' }
        : { guid: GUID, reason: 'AFK', durationMinutes: 1_440 },
    ]);
  });

  it.each([
    [{ open: kick, ok: 'Kick player', title: 'Could not kick the player' }, 'kickPlayer'],
    [{ open: banOnline, ok: 'Ban player', title: 'Could not add the ban' }, 'banPlayer'],
  ] as const)('$title: keeps the input and raises a red toast', async ({ open, ok, title }, fn) => {
    api[fn].mockRejectedValue(new ApiError('boom', 500));
    const dialog = open();
    fill(dialog, REASON, 'AFK');

    press(dialog, ok);

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls[0]?.[0]).toBe(title);
    expect(within(dialog).getByLabelText(REASON)).toHaveValue('AFK');
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ['kick', kick, 'Kick player', 'kickPlayer'],
    ['ban', banOnline, 'Ban player', 'banPlayer'],
  ] as const)('%s closes without asking when the player is gone', async (_k, open, ok, fn) => {
    api[fn].mockRejectedValue(gone());
    const dialog = open();
    fill(dialog, REASON, 'AFK');

    press(dialog, ok);
    await closed();

    expect(toast.error).toHaveBeenCalledWith(
      'Player is no longer there',
      'Nothing was sent. The player left or the slot holds someone else.',
      undefined,
    );
    expect(screen.queryByText(i18n.t('shell.forms.discard.title'))).not.toBeInTheDocument();
    refreshed();
  });

  it.each([
    ['kick', kick, 'Kick player', 'kickPlayer'],
    ['ban', banOnline, 'Ban player', 'banPlayer'],
  ] as const)('%s shows a server field error inline, without a toast', async (_k, open, ok, fn) => {
    api[fn].mockRejectedValue(invalidField());
    const dialog = open();

    press(dialog, ok);

    await waitFor(() =>
      expect(within(dialog).getByLabelText(REASON)).toHaveAttribute('aria-invalid', 'true'),
    );
    expect(dialog).toHaveTextContent('Use one line of Latin letters');
    expect(dialog).not.toHaveTextContent('Raw server text');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['kick', kick, 'Вигнати гравця'],
    ['ban', banOnline, 'Заблокувати гравця'],
    ['offline ban', banOffline, 'Заблокувати гравця'],
  ])(
    '%s refuses a non-ASCII reason inline, in Ukrainian, sending nothing',
    async (_k, open, ok) => {
      await i18n.changeLanguage('uk-UA');
      const dialog = open();
      const reason = within(dialog).getByLabelText('Причина (необов’язково)');
      fireEvent.change(reason, { target: { value: 'чіт' } });

      press(dialog, ok);

      await waitFor(() => expect(reason).toHaveFocus());
      expect(dialog).toHaveTextContent('Введіть один рядок латиницею');
      expect(dialog).not.toHaveTextContent('printable ASCII');
      expect(api.kickPlayer).not.toHaveBeenCalled();
      expect(api.banPlayer).not.toHaveBeenCalled();
      expect(api.addBan).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it('words a gone player in Ukrainian', async () => {
    await i18n.changeLanguage('uk-UA');
    api.kickPlayer.mockRejectedValue(gone());

    press(kick(), 'Вигнати гравця');
    await closed();

    expect(toast.error).toHaveBeenCalledWith(
      'Гравця вже немає',
      'Нічого не надіслано. Гравець вийшов або слот зайняв інший.',
      undefined,
    );
  });

  it('cannot be sent twice or cancelled while pending', async () => {
    api.kickPlayer.mockImplementation(() => new Promise(() => undefined));
    const dialog = kick();

    press(dialog, 'Kick player');
    await waitFor(() => expect(within(dialog).getByLabelText(REASON)).toBeDisabled());
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);

    expect(api.kickPlayer).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('asks before Cancel throws away a typed reason', async () => {
    const dialog = kick();
    fill(dialog, REASON, 'AFK');

    press(dialog, 'Cancel');

    expect(await screen.findByText(i18n.t('shell.forms.discard.title'))).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

const reloads: [BanReloadDto, 'success' | 'warning', RegExp, RegExp][] = [
  ['reloaded', 'success', /was banned\. BattlEye reloaded/, /Ban lifted\. BattlEye reloaded/],
  ['not-running', 'success', /ban is saved to bans\.txt/, /change is saved to bans\.txt/],
  ['not-reloaded', 'warning', /did not reload bans/, /did not reload bans/],
];

describe('ban file changes (AC-14, AC-17)', () => {
  it.each(reloads)('adding a ban: "%s" gives a %s toast', async (reload, kind, text) => {
    api.addBan.mockResolvedValue({
      ban: { target: GUID, targetType: 'guid', expiresAt: null, reason: '' },
      reload,
    });
    const dialog = banOffline();

    press(dialog, 'Ban player');
    await closed();

    expect(toast[kind]).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringMatching(text),
      undefined,
    );
    expect(toast[kind].mock.calls[0]?.[1]).toContain('Alpha');
    expect(toast.error).not.toHaveBeenCalled();
    refreshed();
  });

  it.each(reloads)('lifting a ban: "%s" gives a %s toast', async (reload, kind, _add, text) => {
    api.removeBan.mockResolvedValue({ removed: true, target: GUID, reload });
    const dialog = lift();

    press(dialog, 'Lift ban');
    await closed();

    expect(toast[kind]).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringMatching(text),
      undefined,
    );
    expect(api.removeBan).toHaveBeenCalledWith(SERVER_ID, GUID);
    refreshed();
  });

  it('writes a typed target with the default of 1 day', async () => {
    const dialog = addBan();
    expect(screen.getByRole('dialog', { name: 'Add ban' })).toBe(dialog);
    expect(within(dialog).getByRole('combobox')).toHaveTextContent('1 day');
    fill(dialog, TARGET_LABEL, '203.0.113.10');

    press(dialog, 'Add ban');
    await closed();

    expect(api.addBan).toHaveBeenCalledWith(SERVER_ID, {
      target: '203.0.113.10',
      durationMinutes: 1_440,
      reason: '',
    });
  });

  it('sends the chosen duration', async () => {
    const dialog = banOffline();
    fireEvent.click(within(dialog).getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'Permanent' }));

    press(dialog, 'Ban player');
    await closed();

    expect(api.addBan).toHaveBeenCalledWith(
      SERVER_ID,
      expect.objectContaining({ durationMinutes: 0 }),
    );
  });

  it('refuses a bad target inline and focuses it', async () => {
    const dialog = addBan();
    fill(dialog, TARGET_LABEL, '999.1.1.1');

    press(dialog, 'Add ban');

    const target = within(dialog).getByLabelText(TARGET_LABEL);
    await waitFor(() => expect(target).toHaveFocus());
    expect(dialog).toHaveTextContent('Enter a 32-character BattlEye GUID or an IPv4 address.');
    expect(api.addBan).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with a red toast on a duplicate ban', async () => {
    api.addBan.mockRejectedValue(new ApiError('dup', 409, { errorCode: 'BAN_ALREADY_EXISTS' }));
    const dialog = addBan();
    fill(dialog, TARGET_LABEL, GUID);

    press(dialog, 'Add ban');

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByLabelText(TARGET_LABEL)).toHaveValue(GUID);
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ['another player', 'Alpha', `Remove ${GUID} from bans.txt so Alpha can connect again.`],
    ['the target itself', GUID, `Remove ${GUID} from bans.txt so this player can connect again.`],
  ])('asks to lift a ban, naming %s, with Cancel focused', (_label, name, text) => {
    const dialog = lift(name);

    expect(dialog).toHaveTextContent(text);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(api.removeBan).not.toHaveBeenCalled();
  });
});

describe('confirmations (AC-12, AC-16)', () => {
  it('removes a whitelist entry after confirmation, with a green toast', async () => {
    const dialog = remove();
    expect(dialog).toHaveTextContent(/Every Steam64 and Bohemia UID entry for this player/);

    press(dialog, 'Remove');
    await closed();

    expect(api.removeWhitelist).toHaveBeenCalledWith(SERVER_ID, '76561198000000001');
    expect(toast.success).toHaveBeenCalledWith(
      expect.any(String),
      'Entry removed from whitelist.txt.',
      undefined,
    );
    refreshed();
  });

  it.each([
    ['lift', lift, 'Lift ban', 'removeBan'],
    ['whitelist removal', remove, 'Remove', 'removeWhitelist'],
  ] as const)('a failed %s raises a red toast and stays open', async (_k, open, ok, fn) => {
    api[fn].mockRejectedValue(new ApiError('boom', 500));
    const dialog = open();

    press(dialog, ok);

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
