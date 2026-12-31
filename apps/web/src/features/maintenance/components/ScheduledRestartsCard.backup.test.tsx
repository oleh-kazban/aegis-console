import type { ReactNode } from 'react';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { RestartScheduleDto } from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core/i18n';

import {
  deferred,
  fakeRestartApi,
  listResponse,
  slot,
  spyOnToasts,
  toggle,
} from '../__fixtures__/restart-schedules';
import { renderWithQueryClient, SERVER_ID, serverDetail } from '../__fixtures__/servers';

import { ScheduledRestartsCard } from './ScheduledRestartsCard';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const backupSwitch = (time: string) =>
  screen.getByRole('switch', { name: `Back up before the restart at ${time}` });
const found = (time: string) =>
  screen.findByRole('switch', { name: `Back up before the restart at ${time}` });
const renderCard = () => renderWithQueryClient(<ScheduledRestartsCard serverId={SERVER_ID} />);

describe('backup switch of a restart time (DSM-00244)', () => {
  let api: ReturnType<typeof fakeRestartApi>;

  beforeEach(() => {
    api = fakeRestartApi();
    vi.spyOn(apiClient.servers, 'get').mockResolvedValue(serverDetail());
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en-US');
  });

  it('is off for every time, with a hint that links to the Backups page', async () => {
    renderCard();

    expect(await found('00:00')).not.toBeChecked();
    for (const time of ['06:00', '12:00', '18:00']) {
      expect(backupSwitch(time)).not.toBeChecked();
    }
    expect(backupSwitch('12:00')).toHaveAccessibleDescription(/Each run adds one/);
    expect(screen.getByRole('link', { name: 'limit how many are kept' })).toHaveAttribute(
      'href',
      '/settings/backups',
    );
  });

  it('shows no hint without restart times', async () => {
    api.list.mockResolvedValue(listResponse({ schedules: [] }));

    renderCard();

    await screen.findByRole('heading', { name: 'No daily restart times configured yet.' });
    expect(screen.queryByRole('link', { name: 'limit how many are kept' })).toBeNull();
  });

  it('stays operable and checked for a paused time', async () => {
    api = fakeRestartApi(listResponse({ schedules: [{ ...slot('12:00'), backup: true }] }));

    renderCard();

    expect(await found('12:00')).toBeChecked();
    expect(backupSwitch('12:00')).toBeEnabled();
    expect(toggle('12:00')).not.toBeChecked();
  });

  it.each([
    [false, 'Restart backup switched on', 'The 12:00 restart now takes a backup.'],
    [true, 'Restart backup switched off', 'The 12:00 restart takes no backup.'],
  ])('saves only the switch of that time (was %s)', async (was, title, text) => {
    api = fakeRestartApi(listResponse({ schedules: [{ ...slot('12:00', true), backup: was }] }));
    const toasts = spyOnToasts();
    renderCard();

    await userEvent.click(await found('12:00'));

    await waitFor(() => expect(toasts.success).toHaveBeenCalled());
    expect(toasts.success.mock.calls[0].slice(0, 2)).toEqual([title, text]);
    expect(api.update.mock.calls).toEqual([[SERVER_ID, slot('12:00').id, { backup: !was }]]);
    await waitFor(() => expect(backupSwitch('12:00')).toHaveProperty('checked', !was));
  });

  it('shows the requested value while saving, keeps focus and ignores repeats', async () => {
    const reply = deferred<RestartScheduleDto>();
    api.update.mockReturnValue(reply.promise);
    renderCard();
    const control = await found('12:00');

    control.focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard(' ');

    expect(api.update).toHaveBeenCalledTimes(1);
    expect(control).toBeChecked();
    expect(control).toBeEnabled();
    expect(control).toHaveFocus();
  });

  it('raises a red toast on failure and returns to the stored value', async () => {
    api.update.mockRejectedValue(new Error('Network down'));
    const toasts = spyOnToasts();
    renderCard();

    await userEvent.click(await found('12:00'));

    await waitFor(() => expect(toasts.error).toHaveBeenCalledTimes(1));
    expect(toasts.error.mock.calls[0][0]).toBe('Restart Time Not Changed');
    await waitFor(() => expect(backupSwitch('12:00')).not.toBeChecked());
    expect(toasts.success).not.toHaveBeenCalled();
  });
});
