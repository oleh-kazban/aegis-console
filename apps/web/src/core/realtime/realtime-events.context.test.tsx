import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  RealtimeEventsContext,
  type RealtimeSubscribe,
  useRealtimeEvent,
} from './realtime-events.context';

function setup(subscribe: RealtimeSubscribe, event: string, listener: (data: unknown) => void) {
  return renderHook(({ cb }) => useRealtimeEvent(event, cb), {
    initialProps: { cb: listener },
    wrapper: ({ children }) => (
      <RealtimeEventsContext.Provider value={subscribe}>{children}</RealtimeEventsContext.Provider>
    ),
  });
}

describe('useRealtimeEvent', () => {
  it('subscribes to the named event once and unsubscribes on unmount', () => {
    const unsubscribe = vi.fn();
    const subscribe = vi.fn<RealtimeSubscribe>(() => unsubscribe);

    const { unmount, rerender } = setup(subscribe, 'steam.auth.status', vi.fn());
    rerender({ cb: vi.fn() });

    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledWith('steam.auth.status', expect.any(Function));
    expect(unsubscribe).not.toHaveBeenCalled();

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('delivers data to the latest listener without resubscribing', () => {
    const captured: { deliver?: (data: unknown) => void } = {};
    const subscribe = vi.fn<RealtimeSubscribe>((_event, listener) => {
      captured.deliver = listener;
      return () => undefined;
    });
    const first = vi.fn();
    const second = vi.fn();

    const { rerender } = setup(subscribe, 'e', first);
    rerender({ cb: second });
    captured.deliver?.({ a: 1 });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ a: 1 });
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('does nothing and does not throw without a provider', () => {
    const listener = vi.fn();

    const { unmount } = renderHook(() => useRealtimeEvent('e', listener));
    unmount();

    expect(listener).not.toHaveBeenCalled();
  });
});
