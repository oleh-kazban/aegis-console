import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useServerLogStream } from './useServerLogStream';

const requestSseTicketMock = vi.fn<() => Promise<string | null>>();

vi.mock('../realtime/sse-ticket', () => ({
  requestSseTicket: () => requestSseTicketMock(),
}));

class FakeEventSource {
  static readonly instances: FakeEventSource[] = [];
  readonly listeners = new Map<string, ((event: Event) => void)[]>();
  closed = false;

  constructor(public readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (event: Event) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), cb]);
  }

  emit(type: string) {
    for (const cb of this.listeners.get(type) ?? []) cb(new Event(type));
  }

  close() {
    this.closed = true;
  }
}

const render = () =>
  renderHook(() =>
    useServerLogStream({
      serverId: 'srv-1',
      kind: 'rpt',
      file: 'server.RPT',
      initialOffset: 0,
      enabled: true,
      onLines: vi.fn(),
    }),
  );

const flush = () =>
  act(async () => {
    await Promise.resolve();
  });

describe('useServerLogStream reconnects (AC-1)', () => {
  const OriginalEventSource = globalThis.EventSource;

  beforeEach(() => {
    FakeEventSource.instances.length = 0;
    requestSseTicketMock.mockReset();
    vi.useFakeTimers();
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.EventSource = OriginalEventSource;
  });

  it('retries after a second when no ticket can be fetched, then goes live', async () => {
    requestSseTicketMock.mockResolvedValueOnce(null).mockResolvedValueOnce('ticket-2');

    const { result } = render();
    await flush();

    expect(result.current.status).toBe('reconnecting');
    expect(FakeEventSource.instances).toHaveLength(0);

    await act(async () => {
      vi.advanceTimersByTime(1_000);
      await Promise.resolve();
    });
    act(() => FakeEventSource.instances[0]?.emit('open'));

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(result.current.status).toBe('live');
  });

  it('doubles the wait for each failed ticket up to ten seconds', async () => {
    requestSseTicketMock.mockResolvedValue(null);

    render();
    await flush();
    for (const waitMs of [1_000, 2_000, 4_000, 8_000, 10_000, 10_000]) {
      const before = requestSseTicketMock.mock.calls.length;
      await act(async () => {
        vi.advanceTimersByTime(waitMs - 1);
        await Promise.resolve();
      });
      expect(requestSseTicketMock).toHaveBeenCalledTimes(before);
      await act(async () => {
        vi.advanceTimersByTime(1);
        await Promise.resolve();
      });
      expect(requestSseTicketMock).toHaveBeenCalledTimes(before + 1);
    }
  });

  it('schedules a single retry when the stream reports the error twice', async () => {
    requestSseTicketMock.mockResolvedValue('t');

    render();
    await flush();
    const first = FakeEventSource.instances[0];
    act(() => {
      first?.emit('error');
      first?.emit('error');
    });
    await act(async () => {
      vi.advanceTimersByTime(1_000);
      await Promise.resolve();
    });

    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('opens no stream when it is unmounted while the ticket is still pending', async () => {
    let resolveTicket: (ticket: string) => void = _ticket => undefined;
    requestSseTicketMock.mockReturnValueOnce(
      new Promise<string>(resolve => {
        resolveTicket = resolve;
      }),
    );

    const { unmount } = render();
    unmount();
    await act(async () => {
      resolveTicket('late');
      await Promise.resolve();
    });

    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('cancels a pending retry on unmount', async () => {
    requestSseTicketMock.mockResolvedValue(null);

    const { unmount } = render();
    await flush();
    unmount();
    await act(async () => {
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
    });

    expect(requestSseTicketMock).toHaveBeenCalledTimes(1);
  });
});
