import type { ReactNode } from 'react';

import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { RestartScheduleListResponseDto } from '@aegis/api-contracts';
import { applyServerStatusChanged, createQueryClient } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import {
  fakeRestartApi,
  listResponse,
  nextRow,
  row,
  slot,
} from '../__fixtures__/restart-schedules';
import { OTHER_SERVER_ID, SERVER_ID, serverDetail } from '../__fixtures__/servers';

import { ScheduledRestartsCard } from './ScheduledRestartsCard';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const NOW = '2026-11-17T10:30:00.000Z';

const at = (nextRunAt: string | null, hostTimeZone = 'UTC'): RestartScheduleListResponseDto =>
  listResponse({
    schedules: [slot('00:00', true), slot('06:00'), slot('12:00', true), slot('18:00', true)],
    hostTimeZone,
    nextRunAt,
  });

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The application's query client: no refetch on window focus by default. */
async function renderCard() {
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <ScheduledRestartsCard serverId={SERVER_ID} />
    </QueryClientProvider>,
  );
  await advance(10);
  return client;
}

describe('ScheduledRestartsCard next run (AC-3)', () => {
  let api: ReturnType<typeof fakeRestartApi>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    api = fakeRestartApi();
    vi.spyOn(apiClient.servers, 'get').mockResolvedValue(serverDetail());
  });

  afterEach(async () => {
    focusManager.setFocused(undefined);
    vi.useRealTimers();
    vi.restoreAllMocks();
    await i18n.changeLanguage('en-US');
  });

  // The server's nextRunAt and zone decide the text, whatever the browser's zone is.
  it.each([
    ['UTC', '2026-11-17T12:00:00.000Z', 'today at 12:00 (UTC)', '12:00'],
    ['UTC', '2026-11-18T00:00:00.000Z', 'tomorrow at 00:00 (UTC)', '00:00'],
    ['UTC', '2026-11-19T12:00:00.000Z', 'Nov 19 at 12:00 (UTC)', '12:00'],
    ['America/New_York', '2026-11-17T11:00:00.000Z', 'today at 06:00 (America/New_York)', null],
    ['Asia/Tokyo', '2026-11-17T15:00:00.000Z', 'tomorrow at 00:00 (Asia/Tokyo)', '00:00'],
  ])('shows the next run on the clock of %s for %s', async (zone, nextRunAt, text, tagged) => {
    api.list.mockResolvedValue(at(nextRunAt, zone));

    await renderCard();

    expect(screen.getByText(text)).toBeInTheDocument();
    // 06:00 is switched off here, so it never carries the tag.
    expect(nextRow()).toBe(tagged ? row(tagged) : null);
  });

  it('says none is enabled and tags nothing without a next run', async () => {
    api.list.mockResolvedValue(at(null));

    await renderCard();

    expect(screen.getByText('None enabled (UTC)')).toBeInTheDocument();
    expect(nextRow()).toBeNull();
  });

  it('says the host zone is unknown when this browser does not know it', async () => {
    api.list.mockResolvedValue(at('2026-11-17T12:00:00.000Z', 'Mars/Olympus_Mons'));

    await renderCard();

    expect(screen.getByText('Host time zone unknown')).toBeInTheDocument();
    expect(nextRow()).toBeNull();
  });

  it('reloads after each run time passes and moves the line and the tag', async () => {
    api.list
      .mockResolvedValueOnce(at('2026-11-17T10:31:00.000Z'))
      .mockResolvedValueOnce(at('2026-11-17T12:00:00.000Z'))
      .mockResolvedValue(at('2026-11-17T18:00:00.000Z'));
    await renderCard();

    await advance(59_000);
    expect(api.list).toHaveBeenCalledTimes(1);

    // Within the 5 s floor of the run time.
    await advance(7_000);
    expect(screen.getByText('today at 12:00 (UTC)')).toBeInTheDocument();
    expect(nextRow()).toBe(row('12:00'));

    await advance(89 * 60_000);
    await advance(7_000);
    expect(screen.getByText('today at 18:00 (UTC)')).toBeInTheDocument();
    expect(nextRow()).toBe(row('18:00'));
  });

  it('retries a run time that is already past no faster than every 5 seconds', async () => {
    api.list.mockResolvedValue(at('2026-11-17T10:00:00.000Z'));
    await renderCard();

    await advance(4_900);
    expect(api.list).toHaveBeenCalledTimes(1);

    await advance(200);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('does not poll when no time is enabled', async () => {
    api.list.mockResolvedValue(at(null));
    await renderCard();

    await advance(60 * 60_000);

    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it('is up to date when the operator returns to a tab hidden while the time passed', async () => {
    api.list
      .mockResolvedValueOnce(at('2026-11-17T12:00:00.000Z'))
      .mockResolvedValue(at('2026-11-17T18:00:00.000Z'));
    await renderCard();
    act(() => focusManager.setFocused(false));
    await advance(2 * 60 * 60_000);

    act(() => focusManager.setFocused(true));
    await advance(10_000);

    expect(screen.getByText('today at 18:00 (UTC)')).toBeInTheDocument();
  });

  const statusChanged = (serverId: string) => ({
    serverId,
    status: 'running',
    lastExit: null,
    pendingStop: null,
    restartRequested: false,
  });

  it("reloads when the server's status changes", async () => {
    api.list
      .mockResolvedValueOnce(at('2026-11-17T12:00:00.000Z'))
      .mockResolvedValue(at('2026-11-17T18:00:00.000Z'));
    const client = await renderCard();

    await act(async () => applyServerStatusChanged(client, statusChanged(SERVER_ID)));
    await advance(10);

    expect(screen.getByText('today at 18:00 (UTC)')).toBeInTheDocument();
  });

  it("does not reload for another server's status change", async () => {
    const client = await renderCard();

    await act(async () => applyServerStatusChanged(client, statusChanged(OTHER_SERVER_ID)));
    await advance(10);

    expect(api.list).toHaveBeenCalledTimes(1);
  });
});
