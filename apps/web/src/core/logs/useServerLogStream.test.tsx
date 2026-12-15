import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOG_LINES_EVENT, LOG_ROTATED_EVENT } from '@aegis/api-contracts';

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
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  emit(type: string, data?: unknown) {
    const event =
      data === undefined ? new Event(type) : new MessageEvent(type, { data: JSON.stringify(data) });
    for (const cb of this.listeners.get(type) ?? []) {
      cb(event);
    }
  }

  close() {
    this.closed = true;
  }
}

describe('useServerLogStream (DSM-00206, DSM-00209)', () => {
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

  it('stays idle when disabled and closes cleanly on unmount', async () => {
    const { result, unmount } = renderHook(() =>
      useServerLogStream({
        serverId: 'srv-1',
        kind: 'rpt',
        file: 'server.RPT',
        initialOffset: 10,
        enabled: false,
        onLines: vi.fn(),
      }),
    );

    expect(result.current.status).toBe('idle');
    expect(FakeEventSource.instances).toHaveLength(0);
    unmount();
  });

  it('streams log.lines, handles log.rotated, and resumes from the latest offset on reconnect', async () => {
    requestSseTicketMock.mockResolvedValueOnce('ticket-1').mockResolvedValueOnce('ticket-2');
    const onLines = vi.fn();
    const onRotated = vi.fn();

    const { result, unmount } = renderHook(() =>
      useServerLogStream({
        serverId: 'srv-1',
        kind: 'rpt',
        file: 'old.RPT',
        initialOffset: 20,
        enabled: true,
        onLines,
        onRotated,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(FakeEventSource.instances).toHaveLength(1);
    const first = FakeEventSource.instances[0];
    expect(first.url).toContain(
      '/api/v1/servers/srv-1/logs/rpt/stream?ticket=ticket-1&file=old.RPT&from=20',
    );

    act(() => {
      first.emit('open');
      first.emit(LOG_LINES_EVENT, { file: 'old.RPT', lines: ['line a'], offset: 30 });
      first.emit(LOG_ROTATED_EVENT, {
        previousFile: 'old.RPT',
        file: { name: 'new.RPT', size: 12, modifiedAt: '2026-11-17T12:00:00.000Z' },
      });
      first.emit(LOG_LINES_EVENT, { file: 'new.RPT', lines: ['fresh'], offset: 12 });
    });

    expect(result.current.status).toBe('live');
    expect(onLines).toHaveBeenCalledTimes(2);
    expect(onRotated).toHaveBeenCalledWith({
      previousFile: 'old.RPT',
      file: { name: 'new.RPT', size: 12, modifiedAt: '2026-11-17T12:00:00.000Z' },
    });

    // Simulate drop -> reconnects with fresh ticket from new.RPT offset 12
    act(() => {
      first.emit('error');
    });
    expect(first.closed).toBe(true);
    expect(result.current.status).toBe('reconnecting');

    await act(async () => {
      vi.advanceTimersByTime(1_000);
      await Promise.resolve();
    });

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.instances[1].url).toContain('ticket=ticket-2&file=new.RPT&from=12');

    unmount();
    expect(FakeEventSource.instances[1].closed).toBe(true);
  });
});
