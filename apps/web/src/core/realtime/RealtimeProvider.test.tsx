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
import { serverQueryKeys } from '../server/server.queries';

import { useRealtimeState } from './realtime.context';
import type { EventSourceLike } from './realtime-connection';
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

  it('reports closed outside a provider', () => {
    render(<StateProbe />);
    expect(screen.getByTestId('state')).toHaveTextContent('closed');
  });
});
