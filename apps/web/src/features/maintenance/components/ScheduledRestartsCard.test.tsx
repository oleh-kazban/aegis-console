import type { ReactNode } from 'react';

import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { RestartScheduleListResponseDto } from '@aegis/api-contracts';
import { createQueryClient, serverQueryKeys } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import {
  addButton,
  apiError,
  DEFAULT_TIMES,
  deferred,
  fakeRestartApi,
  listResponse,
  spyOnToasts,
  times,
  toggle,
} from '../__fixtures__/restart-schedules';
import { renderWithQueryClient, SERVER_ID, serverDetail } from '../__fixtures__/servers';

import { PlayerWarningsCard } from './PlayerWarningsCard';
import { ScheduledRestartsCard } from './ScheduledRestartsCard';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const renderCard = () => renderWithQueryClient(<ScheduledRestartsCard serverId={SERVER_ID} />);

describe('ScheduledRestartsCard', () => {
  let api: ReturnType<typeof fakeRestartApi>;

  beforeEach(() => {
    api = fakeRestartApi();
    vi.spyOn(apiClient.servers, 'get').mockResolvedValue(serverDetail());
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en-US');
  });

  describe('saved restart times (AC-1)', () => {
    it("shows the active server's times from the API, a new server's four all off", async () => {
      renderCard();

      await waitFor(() => expect(times()).toEqual(DEFAULT_TIMES));

      expect(api.list).toHaveBeenCalledWith(SERVER_ID);
      for (const time of DEFAULT_TIMES) {
        expect(toggle(time)).not.toBeChecked();
      }
      expect(screen.getByText('None enabled (UTC)')).toBeInTheDocument();
      expect(screen.queryByText(/preview/i)).not.toBeInTheDocument();
    });

    it('shows neither times nor an empty state while loading, and cannot add yet', () => {
      api.list.mockReturnValue(new Promise(() => undefined));

      renderCard();

      expect(times()).toEqual([]);
      expect(screen.queryByRole('heading', { name: /No daily restart/ })).not.toBeInTheDocument();
      expect(screen.getByText('—')).toBeInTheDocument();
      expect(addButton()).toBeDisabled();
    });

    it('says the times could not be loaded, without a toast, and loads them on retry', async () => {
      const toasts = spyOnToasts();
      api.list.mockRejectedValueOnce(apiError(500, 'INTERNAL_SERVER_ERROR'));
      // The application's client, whose query cache toasts failed queries.
      const client = createQueryClient();
      client.setDefaultOptions({ queries: { retry: false } });
      render(
        <QueryClientProvider client={client}>
          <ScheduledRestartsCard serverId={SERVER_ID} />
        </QueryClientProvider>,
      );

      expect(
        await screen.findByRole('heading', { name: 'Restart times could not be loaded.' }),
      ).toBeInTheDocument();
      expect(addButton()).toBeDisabled();
      expect(toasts.error).not.toHaveBeenCalled();

      const reply = deferred<RestartScheduleListResponseDto>();
      api.list.mockReturnValueOnce(reply.promise);
      const retry = screen.getByRole('button', { name: 'Retry' });

      await userEvent.click(retry);

      // While the retry is pending the error stays, with the same focused button marked loading.
      await waitFor(() => expect(retry).toHaveAttribute('aria-busy', 'true'));
      expect(
        screen.getByRole('heading', { name: 'Restart times could not be loaded.' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBe(retry);
      expect(retry).toHaveFocus();

      await act(async () => reply.resolve(listResponse()));

      await waitFor(() => expect(times()).toEqual(DEFAULT_TIMES));
      expect(addButton()).toBeEnabled();
    });

    it('shows the empty state for a server without times', async () => {
      api.list.mockResolvedValue(listResponse({ schedules: [] }));

      renderCard();

      expect(
        await screen.findByRole('heading', { name: 'No daily restart times configured yet.' }),
      ).toBeInTheDocument();
      expect(addButton()).toBeEnabled();
    });
  });

  describe('warnings summary (AC-4)', () => {
    const summary = async (name: string) =>
      (await screen.findByRole('link', { name })).parentElement?.textContent;

    it.each([
      [
        'en-US',
        [30, 20, 15, 10, 5, 4, 3, 2],
        'RCON warnings',
        'RCON warnings at 30, 20, 15, 10, 5, 4, 3, 2 and 1 minutes',
      ],
      ['en-US', [], 'RCON warning', 'RCON warning at 1 minute'],
      ['uk-UA', [45, 7], 'Попередження RCON', 'Попередження RCON за 45, 7 та 1 хв'],
      ['uk-UA', [], 'Попередження RCON', 'Попередження RCON за 1 хв'],
    ])('links the warnings text in %s for %j', async (language, minutes, link, text) => {
      await i18n.changeLanguage(language);
      vi.mocked(apiClient.servers.get).mockResolvedValue(
        serverDetail({ playerWarningMinutes: minutes }),
      );

      renderCard();

      expect(await summary(link)).toBe(text);
    });

    it('shows no warnings line while the server detail is loading', () => {
      vi.mocked(apiClient.servers.get).mockReturnValue(new Promise(() => undefined));

      renderCard();

      expect(screen.queryByText(/RCON warning/)).not.toBeInTheDocument();
    });

    it('scrolls to the notifications card and focuses its input from the keyboard', async () => {
      const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
      const user = userEvent.setup();
      const client = renderWithQueryClient(
        <>
          <ScheduledRestartsCard serverId={SERVER_ID} />
          <PlayerWarningsCard serverId={SERVER_ID} />
        </>,
      );
      client.setQueryData(serverQueryKeys.detail(SERVER_ID), serverDetail());
      const link = await screen.findByRole('link', { name: 'RCON warnings' });
      const input = await screen.findByRole('combobox', {
        name: 'Player warning times (minutes)',
      });
      link.focus();

      await user.keyboard('{Enter}');

      expect(input).toHaveFocus();
      expect(scroll.mock.contexts).toContain(document.getElementById('player-warnings'));
      expect(document.getElementById('player-warnings')).toHaveTextContent(
        'Stop and restart notifications',
      );
    });

    it('is a link in the tab order', async () => {
      const user = userEvent.setup();
      renderCard();
      const link = await screen.findByRole('link', { name: 'RCON warnings' });
      await waitFor(() => expect(addButton()).toBeEnabled());
      addButton().focus();

      await user.tab();

      expect(link).toHaveFocus();
    });
  });
});
