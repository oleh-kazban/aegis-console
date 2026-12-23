import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerLogAlertsResponseDto } from '@aegis/api-contracts';

import { serverQueries, serverQueryKeys } from '../server/server.queries';

import type { EventSourceLike } from './realtime-connection';
import { RealtimeProvider } from './RealtimeProvider';
import { TASKS_QUERY_KEY } from './task-progress.realtime';

const ID = '22222222-2222-4222-8222-222222222222';

class FakeEventSource implements EventSourceLike {
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly listeners = new Map<string, (event: MessageEvent<string>) => void>();
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, listener);
  }
  close() {
    // Nothing to release in the fake.
  }
}

describe('RealtimeProvider routes log alerts and telemetry into the cache (AC-5)', () => {
  let source: FakeEventSource | undefined;
  const createEventSource = (url: string) => {
    source = new FakeEventSource(url);
    return source;
  };

  beforeEach(() => {
    source = undefined;
    vi.spyOn(apiClient.client, 'getToken').mockReturnValue('jwt-token');
    vi.spyOn(apiClient.realtime, 'createTicket').mockResolvedValue({
      ticket: 't',
      expiresAt: '2026-11-17T10:00:30.000Z',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const emit = (type: string, data: unknown) =>
    act(() =>
      source?.listeners.get(type)?.(new MessageEvent(type, { data: JSON.stringify(data) })),
    );

  it('stores a server.log.alert in the alerts query of its server', async () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <RealtimeProvider createEventSource={createEventSource}>
          <span />
        </RealtimeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(source).toBeDefined());
    const alert = {
      id: 'alert-1',
      serverId: ID,
      serverName: 'Main',
      kind: 'rpt',
      file: 'x.RPT',
      alertKind: 'diagnostic',
      severity: 'error',
      diagnosticCode: 'native_crash',
      message: 'Access Violation',
      searchHint: 'Access Violation',
      count: 1,
      at: '2026-11-17T12:00:00.000Z',
    };

    emit('server.log.alert', alert);

    expect(
      queryClient.getQueryData<ServerLogAlertsResponseDto>(serverQueries.logAlerts(ID).queryKey)
        ?.alerts,
    ).toEqual([alert]);
  });

  it('appends a server.telemetry sample to the loaded telemetry', async () => {
    const queryClient = new QueryClient();
    const sample = (at: string) => ({
      at,
      process: null,
      host: {
        cpuPercent: 1,
        memoryTotalBytes: 2,
        memoryUsedBytes: 1,
        diskFreeBytes: null,
        diskTotalBytes: null,
      },
    });
    queryClient.setQueryData(serverQueryKeys.telemetry(ID), {
      samples: [sample('2026-12-12T10:00:00.000Z')],
    });
    render(
      <QueryClientProvider client={queryClient}>
        <RealtimeProvider createEventSource={createEventSource}>
          <span />
        </RealtimeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(source).toBeDefined());

    emit('server.telemetry', { serverId: ID, sample: sample('2026-12-12T10:00:05.000Z') });

    expect(
      queryClient.getQueryData<{ samples: unknown[] }>(serverQueryKeys.telemetry(ID))?.samples,
    ).toHaveLength(2);
  });

  it('stores a task.progress event in the tasks list cache', async () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <RealtimeProvider createEventSource={createEventSource}>
          <span />
        </RealtimeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(source).toBeDefined());
    const task = {
      id: '33333333-3333-4333-8333-333333333333',
      kind: 'mod_download',
      serverId: ID,
      label: 'Downloading CF',
      state: 'running',
      progress: { percent: 10, phase: 'downloading' },
      message: null,
      errorCode: null,
      startedAt: '2026-12-20T10:00:00.000Z',
      finishedAt: null,
    };

    emit('task.progress', { task });

    expect(queryClient.getQueryData<{ tasks: unknown[] }>(TASKS_QUERY_KEY)?.tasks).toEqual([task]);
  });
});
