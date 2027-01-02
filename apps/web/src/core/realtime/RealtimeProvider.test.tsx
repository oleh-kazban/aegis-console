import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerSummaryDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import {
  isConnectionToastShown,
  markConnectionToastShown,
  resetConnectionOutage,
} from '../notifications';
import { useNotificationStore } from '../notifications/notification.store';
import { serverQueryKeys } from '../server/server.queries';

import { useRealtimeState } from './realtime.context';
import type { EventSourceLike } from './realtime-connection';
import { useRealtimeEvent } from './realtime-events.context';
import { RealtimeProvider } from './RealtimeProvider';

const ID = '22222222-2222-4222-8222-222222222222';

class FakeEventSource implements EventSourceLike {
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  readonly listeners = new Map<string, (event: MessageEvent<string>) => void>();
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, listener);
  }
  close() {
    this.closed = true;
  }
}

function StateProbe() {
  return <span data-testid="state">{useRealtimeState()}</span>;
}

describe('RealtimeProvider', () => {
  let sources: FakeEventSource[];
  const createEventSource = (url: string) => {
    const source = new FakeEventSource(url);
    sources.push(source);
    return source;
  };

  beforeEach(() => {
    sources = [];
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt-token');
    vi.spyOn(apiClient.realtime, 'createTicket').mockResolvedValue({
      ticket: 'single-use-ticket',
      expiresAt: '2026-11-17T10:00:30.000Z',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens one subscription, exposes its state, routes status events into the cache and closes on unmount', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData<ServerSummaryDto[]>(serverQueryKeys.list(), [
      {
        id: ID,
        name: 'Namalsk',
        status: 'running',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        isDefault: false,
        lastExit: null,
        createdAt: '2026-11-17T10:00:00.000Z',
        updatedAt: '2026-11-17T10:00:00.000Z',
      },
    ]);

    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <RealtimeProvider createEventSource={createEventSource}>
          <StateProbe />
        </RealtimeProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(sources).toHaveLength(1));
    expect(sources[0].url).toBe('/api/v1/realtime/sse?ticket=single-use-ticket');
    expect(apiClient.realtime.createTicket).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('state')).toHaveTextContent('connecting');

    act(() => sources[0].onopen?.(new Event('open')));
    expect(screen.getByTestId('state')).toHaveTextContent('open');

    act(() =>
      sources[0].listeners.get('server.status.changed')?.(
        new MessageEvent('server.status.changed', {
          data: JSON.stringify({
            serverId: ID,
            status: 'stopping',
            lastExit: null,
            pendingStop: null,
            restartRequested: false,
          }),
        }),
      ),
    );
    expect(queryClient.getQueryData<ServerSummaryDto[]>(serverQueryKeys.list())?.[0].status).toBe(
      'stopping',
    );

    act(() =>
      sources[0].listeners.get('server.stop.failed')?.(
        new MessageEvent('server.stop.failed', {
          data: JSON.stringify({
            serverId: ID,
            errorCode: 'SERVER_RCON_UNREACHABLE',
            message: 'x',
          }),
        }),
      ),
    );
    expect(queryClient.getQueryData(serverQueryKeys.stopFailure(ID))).toMatchObject({
      errorCode: 'SERVER_RCON_UNREACHABLE',
    });

    act(() =>
      sources[0].listeners.get('server.autostart.failed')?.(
        new MessageEvent('server.autostart.failed', {
          data: JSON.stringify({ serverId: ID, reason: 'gave_up' }),
        }),
      ),
    );
    expect(useNotificationStore.getState().notifications.map(n => n.id)).toContain(
      `server.autostart.failed:${ID}`,
    );

    act(() =>
      sources[0].listeners.get('server.restart.failed')?.(
        new MessageEvent('server.restart.failed', {
          data: JSON.stringify({
            serverId: ID,
            phase: 'start',
            errorCode: 'SERVER_START_FAILED',
            message: 'x',
          }),
        }),
      ),
    );
    expect(queryClient.getQueryData(serverQueryKeys.restartFailure(ID))).toMatchObject({
      phase: 'start',
    });

    unmount();
    expect(sources[0].closed).toBe(true);
  });

  describe('connection restored', () => {
    const renderProvider = () =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <RealtimeProvider createEventSource={createEventSource}>
            <StateProbe />
          </RealtimeProvider>
        </QueryClientProvider>,
      );

    it('toasts "Connection restored" once and resets the outage gate when the stream reopens after an error', async () => {
      const success = vi.spyOn(showToast, 'success').mockReturnValue('toast-id');
      resetConnectionOutage();
      renderProvider();
      await waitFor(() => expect(sources).toHaveLength(1));
      act(() => sources[0].onopen?.(new Event('open')));
      expect(success).not.toHaveBeenCalled();

      markConnectionToastShown();
      act(() => sources[0].onerror?.(new Event('error')));
      expect(screen.getByTestId('state')).toHaveTextContent('reconnecting');
      await waitFor(() => expect(sources).toHaveLength(2), { timeout: 4000 });
      act(() => sources[1].onopen?.(new Event('open')));

      expect(screen.getByTestId('state')).toHaveTextContent('open');
      expect(success).toHaveBeenCalledTimes(1);
      expect(success).toHaveBeenCalledWith(
        'Connection restored',
        'The Aegis server is reachable again.',
        undefined,
      );
      expect(isConnectionToastShown()).toBe(false);
    });

    it('does not toast on the first open', async () => {
      const success = vi.spyOn(showToast, 'success').mockReturnValue('toast-id');
      renderProvider();
      await waitFor(() => expect(sources).toHaveLength(1));

      act(() => sources[0].onopen?.(new Event('open')));

      expect(success).not.toHaveBeenCalled();
    });
  });

  describe('event listeners (steam.auth.*)', () => {
    const STEAM_EVENTS = [
      'steam.auth.challenge',
      'steam.auth.challenge.expired',
      'steam.auth.status',
      'steam.auth.failed',
    ];

    function Listener({ event, onData }: { event: string; onData: (data: unknown) => void }) {
      useRealtimeEvent(event, onData);
      return null;
    }

    const client = new QueryClient();
    const tree = (children: ReactNode) => (
      <QueryClientProvider client={client}>
        <RealtimeProvider createEventSource={createEventSource}>{children}</RealtimeProvider>
      </QueryClientProvider>
    );
    const renderWith = (children: ReactNode) => render(tree(children));

    const message = (type: string, data: unknown) =>
      new MessageEvent(type, { data: JSON.stringify(data) });

    it('subscribes the one connection to every steam.auth event', async () => {
      renderWith(null);
      await waitFor(() => expect(sources).toHaveLength(1));

      for (const event of STEAM_EVENTS) {
        expect(sources[0].listeners.has(event)).toBe(true);
      }
    });

    it('delivers the parsed payload to listeners of that event only, on a single connection', async () => {
      const onChallenge = vi.fn();
      const onStatus = vi.fn();
      renderWith(
        <>
          <Listener event="steam.auth.challenge" onData={onChallenge} />
          <Listener event="steam.auth.status" onData={onStatus} />
        </>,
      );
      await waitFor(() => expect(sources).toHaveLength(1));

      act(() =>
        sources[0].listeners.get('steam.auth.challenge')?.(
          message('steam.auth.challenge', { challengeId: 'c1' }),
        ),
      );

      expect(onChallenge).toHaveBeenCalledTimes(1);
      expect(onChallenge).toHaveBeenCalledWith({ challengeId: 'c1' });
      expect(onStatus).not.toHaveBeenCalled();
      expect(sources).toHaveLength(1);
    });

    it('delivers one event to every listener of it', async () => {
      const a = vi.fn();
      const b = vi.fn();
      renderWith(
        <>
          <Listener event="steam.auth.failed" onData={a} />
          <Listener event="steam.auth.failed" onData={b} />
        </>,
      );
      await waitFor(() => expect(sources).toHaveLength(1));

      act(() =>
        sources[0].listeners.get('steam.auth.failed')?.(
          message('steam.auth.failed', { code: 'X' }),
        ),
      );

      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
    });

    it('stops delivering after the listener unmounts and keeps the connection open', async () => {
      const onData = vi.fn();
      const view = renderWith(<Listener event="steam.auth.status" onData={onData} />);
      await waitFor(() => expect(sources).toHaveLength(1));

      view.rerender(tree(null));
      act(() =>
        sources[0].listeners.get('steam.auth.status')?.(
          message('steam.auth.status', { status: 'AUTHENTICATED' }),
        ),
      );

      expect(onData).not.toHaveBeenCalled();
      expect(sources).toHaveLength(1);
      expect(sources[0].closed).toBe(false);
    });

    it('does not break the cache handlers for server events when a listener exists', async () => {
      renderWith(<Listener event="steam.auth.status" onData={vi.fn()} />);
      await waitFor(() => expect(sources).toHaveLength(1));

      expect(sources[0].listeners.has('server.status.changed')).toBe(true);
    });
  });

  it('reports closed outside a provider', () => {
    render(<StateProbe />);
    expect(screen.getByTestId('state')).toHaveTextContent('closed');
  });
});
