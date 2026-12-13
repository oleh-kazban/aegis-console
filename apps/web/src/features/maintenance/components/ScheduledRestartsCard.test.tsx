import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { serverQueryKeys } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import { SERVER_ID, serverDetail } from '../__fixtures__/servers';

import { ScheduledRestartsCard } from './ScheduledRestartsCard';

// The card starts with 00:00, 06:00, 12:00 and 18:00, all enabled.

type Detail = { hostTimeZone?: string; playerWarningMinutes?: number[] } | null;

/** `detail: null` leaves the server detail unloaded. */
function renderCard(detail: Detail = { hostTimeZone: 'UTC' }, now = '2026-11-17T08:00:00Z') {
  vi.setSystemTime(new Date(now));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (detail) {
    client.setQueryData(serverQueryKeys.detail(SERVER_ID), serverDetail(detail as object));
  }
  render(
    <QueryClientProvider client={client}>
      <ScheduledRestartsCard serverId={SERVER_ID} />
    </QueryClientProvider>,
  );
}

// A block body, so act takes its synchronous form and has finished when tick returns.
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const row = (time: string) => screen.getByText(time, { selector: 'li span' }).closest('li');
const nextRow = () => screen.queryByText('Next', { selector: 'li *' })?.closest('li') ?? null;
const times = () =>
  screen.getAllByRole('listitem').map(item => item.textContent?.match(/\d\d:\d\d/)?.[0]);
const toggleTime = (time: string) =>
  fireEvent.click(screen.getByRole('switch', { name: `Toggle scheduled restart at ${time}` }));
const trigger = () => screen.getByRole('button', { name: /^Daily time/ });
const pickHour = (hour: string) => {
  if (!screen.queryByRole('listbox', { name: 'Hours' })) {
    fireEvent.click(trigger());
  }
  fireEvent.click(
    within(screen.getByRole('listbox', { name: 'Hours' })).getByRole('option', { name: hour }),
  );
};

describe('ScheduledRestartsCard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(apiClient.servers, 'get').mockReturnValue(new Promise(() => undefined));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('warnings summary (AC-1)', () => {
    afterEach(async () => {
      await i18n.changeLanguage('en-US');
    });

    it.each([
      [
        'en-US',
        [30, 20, 15, 10, 5, 4, 3, 2],
        'RCON warnings at 30, 20, 15, 10, 5, 4, 3, 2 and 1 minutes',
      ],
      ['en-US', [45, 7], 'RCON warnings at 45, 7 and 1 minutes'],
      ['en-US', [], 'RCON warning at 1 minute'],
      ['uk-UA', [45, 7], 'Попередження RCON за 45, 7 та 1 хв'],
      ['uk-UA', [], 'Попередження RCON за 1 хв'],
    ])(
      "lists the server's warning minutes plus 1 in %s for %j",
      async (language, minutes, text) => {
        await i18n.changeLanguage(language);

        renderCard({ hostTimeZone: 'UTC', playerWarningMinutes: minutes });

        expect(screen.getByText(text)).toBeInTheDocument();
      },
    );

    it('shows no warnings line while the server detail is loading', () => {
      renderCard(null);

      expect(screen.queryByText(/RCON warning/)).not.toBeInTheDocument();
    });
  });

  describe('host time zone (AC-2)', () => {
    // One instant, 10:30 UTC: the result depends only on the host's zone.
    it.each([
      ['UTC', 'today at 12:00 (UTC)', '12:00'],
      ['America/New_York', 'today at 06:00 (America/New_York)', '06:00'],
      ['Asia/Tokyo', 'tomorrow at 00:00 (Asia/Tokyo)', '00:00'],
    ])('computes the next run on the clock of %s', (zone, text, time) => {
      renderCard({ hostTimeZone: zone }, '2026-11-17T10:30:00Z');

      expect(screen.getByText(text)).toBeInTheDocument();
      expect(nextRow()).toBe(row(time));
    });

    it('treats a time equal to the current host minute as already past', () => {
      renderCard(undefined, '2026-11-17T12:00:00Z');

      expect(screen.getByText('today at 18:00 (UTC)')).toBeInTheDocument();
    });

    it.each([
      ['not known to this browser', { hostTimeZone: 'Mars/Olympus_Mons' }],
      ['missing from the server detail', { hostTimeZone: undefined }],
    ])('says the zone is unknown and marks no next time when it is %s', (_case, detail) => {
      renderCard(detail);

      expect(screen.getByText('Host time zone unknown')).toBeInTheDocument();
      expect(nextRow()).toBeNull();
    });

    it('shows a dash and marks no next time while the server detail is loading', () => {
      renderCard(null);

      expect(screen.getByText('—')).toBeInTheDocument();
      expect(screen.queryByText('Host time zone unknown')).not.toBeInTheDocument();
      expect(nextRow()).toBeNull();
    });
  });

  describe('next run over time (AC-5)', () => {
    it('moves the marker and the text to the following time once one passes', () => {
      renderCard(undefined, '2026-11-17T11:59:30Z');
      expect(screen.getByText('today at 12:00 (UTC)')).toBeInTheDocument();
      expect(nextRow()).toBe(row('12:00'));

      tick(31_000);

      expect(screen.getByText('today at 18:00 (UTC)')).toBeInTheDocument();
      expect(nextRow()).toBe(row('18:00'));
    });

    it('says tomorrow after the last enabled time of the day', () => {
      renderCard(undefined, '2026-11-17T17:59:30Z');

      tick(31_000);

      expect(screen.getByText('tomorrow at 00:00 (UTC)')).toBeInTheDocument();
    });

    it('says today again after midnight', () => {
      renderCard(undefined, '2026-11-17T23:59:30Z');
      expect(screen.getByText('tomorrow at 00:00 (UTC)')).toBeInTheDocument();

      tick(31_000);

      expect(screen.getByText('today at 06:00 (UTC)')).toBeInTheDocument();
    });

    it('skips a time that is switched off and takes it back when switched on', () => {
      renderCard();

      toggleTime('12:00');
      expect(screen.getByText('today at 18:00 (UTC)')).toBeInTheDocument();
      expect(within(row('12:00') as HTMLElement).getByText('Paused')).toBeInTheDocument();

      toggleTime('12:00');
      expect(screen.getByText('today at 12:00 (UTC)')).toBeInTheDocument();
      expect(within(row('12:00') as HTMLElement).queryByText('Paused')).not.toBeInTheDocument();
    });

    it('says none is enabled when every time is switched off', () => {
      renderCard();

      ['00:00', '06:00', '12:00', '18:00'].forEach(toggleTime);

      expect(screen.getByText('None enabled (UTC)')).toBeInTheDocument();
      expect(nextRow()).toBeNull();
    });
  });

  describe('adding a time (AC-3)', () => {
    it.each(['Cancel', 'Add time'])(
      'opens with no time selected, also after "%s" closed it with one picked',
      closer => {
        renderCard();
        click('Add time');
        expect(trigger()).toHaveTextContent('Select time');
        pickHour('09');

        click(closer);
        click('Add time');

        expect(trigger()).toHaveTextContent('Select time');
      },
    );

    it('adds the picked time in clock order, closes the form and recomputes the next run', () => {
      renderCard();
      click('Add time');
      pickHour('09');

      click('Add');

      expect(times()).toEqual(['00:00', '06:00', '09:00', '12:00', '18:00']);
      expect(nextRow()).toBe(row('09:00'));
      expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
      click('Add time');
      expect(trigger()).toHaveTextContent('Select time');
    });

    it('refuses an empty time with an inline message', () => {
      renderCard();
      click('Add time');

      click('Add');

      expect(screen.getByText('Select a time.')).toBeInTheDocument();
      expect(times()).toHaveLength(4);
    });

    it('refuses a listed time, and clears the message when the value changes', () => {
      renderCard();
      click('Add time');
      pickHour('06');

      click('Add');
      expect(screen.getByText('06:00 is already in the list.')).toBeInTheDocument();
      expect(times()).toHaveLength(4);

      pickHour('07');
      expect(screen.queryByText(/already in the list/)).not.toBeInTheDocument();
    });

    it.each(['Cancel', 'Add time'])('forgets the message when "%s" closes the form', closer => {
      renderCard();
      click('Add time');
      click('Add');

      click(closer);
      expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
      click('Add time');

      expect(screen.queryByText('Select a time.')).not.toBeInTheDocument();
    });
  });

  describe('deleting a time (AC-4, AC-6)', () => {
    const remove = (time: string) => click(`Remove scheduled restart at ${time}`);
    const answer = (name: string) =>
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name }));

    it('asks for confirmation that names the time', () => {
      renderCard();

      remove('12:00');

      const dialog = screen.getByRole('alertdialog');
      expect(within(dialog).getByText('Remove the 12:00 restart?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('The server will no longer restart at 12:00 each day.'),
      ).toBeInTheDocument();
      expect(times()).toHaveLength(4);
    });

    it('keeps the time on cancel', () => {
      renderCard();
      remove('12:00');

      answer('Cancel');

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(times()).toEqual(['00:00', '06:00', '12:00', '18:00']);
    });

    it('removes only the confirmed time', () => {
      renderCard();
      remove('12:00');

      answer('Remove');

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(times()).toEqual(['00:00', '06:00', '18:00']);
      expect(screen.getByText('today at 18:00 (UTC)')).toBeInTheDocument();
    });

    it('moves focus to "Add time", as the deleted row took its button along', () => {
      renderCard();
      remove('12:00');

      answer('Remove');

      expect(screen.getByRole('button', { name: 'Add time' })).toHaveFocus();
    });

    it('shows the kit empty state once the list is empty', () => {
      renderCard();

      for (const time of ['00:00', '06:00', '12:00', '18:00']) {
        remove(time);
        answer('Remove');
      }

      expect(
        screen.getByRole('heading', { name: 'No daily restart times configured yet.' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('list')).not.toBeInTheDocument();
      expect(screen.getByText('None enabled (UTC)')).toBeInTheDocument();
    });
  });
});
