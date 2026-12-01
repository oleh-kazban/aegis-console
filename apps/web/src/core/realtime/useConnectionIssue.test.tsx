import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RealtimeStateContext } from './realtime.context';
import type { RealtimeState } from './realtime-connection';
import { CONNECTION_INDICATOR_DELAY_MS, useConnectionIssue } from './useConnectionIssue';

describe('useConnectionIssue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Renders with a provider whose value follows `state`, so a rerender changes it. */
  function renderWithState(initial: RealtimeState, delayMs?: number) {
    let current = initial;
    const hook = renderHook(() => useConnectionIssue(delayMs), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <RealtimeStateContext.Provider value={current}>{children}</RealtimeStateContext.Provider>
      ),
    });
    return {
      result: hook.result,
      setState(next: RealtimeState) {
        current = next;
        hook.rerender();
      },
    };
  }

  it('uses a 2 second delay by default', () => {
    expect(CONNECTION_INDICATOR_DELAY_MS).toBe(2000);
  });

  it('shows nothing while the connection is open', () => {
    const { result } = renderWithState('open');

    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(result.current).toBeNull();
  });

  it('shows nothing during the first connect, however long it takes', () => {
    const { result } = renderWithState('connecting');

    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(result.current).toBeNull();
  });

  it('shows "reconnecting" only after 2000 ms', () => {
    const { result } = renderWithState('reconnecting');

    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(result.current).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('reconnecting');
  });

  it('shows "lost" after 2 seconds when the connection is closed', () => {
    const { result } = renderWithState('closed');

    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(result.current).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('lost');
  });

  it('hides the indicator at once when the connection opens again', () => {
    const { result, setState } = renderWithState('reconnecting');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current).toBe('reconnecting');

    setState('open');

    expect(result.current).toBeNull();
  });

  it('does not show an indicator for an outage that ended before the delay', () => {
    const { result, setState } = renderWithState('reconnecting');
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    setState('open');
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(result.current).toBeNull();
  });

  it('honours a custom delay', () => {
    const { result } = renderWithState('reconnecting', 500);

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(result.current).toBe('reconnecting');
  });

  it('clears its timer on unmount', () => {
    const { result } = renderWithState('reconnecting');
    expect(result.current).toBeNull();
    const view = renderHook(() => useConnectionIssue(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <RealtimeStateContext.Provider value="reconnecting">
          {children}
        </RealtimeStateContext.Provider>
      ),
    });

    view.unmount();

    // Only the first hook's timer is left.
    expect(vi.getTimerCount()).toBe(1);
  });
});
