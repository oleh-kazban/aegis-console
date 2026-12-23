import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useNow } from './useNow';

const START = Date.parse('2026-12-23T10:00:00.000Z');

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the current time and starts no timer while disabled', () => {
    const { result } = renderHook(() => useNow(1000, false));

    expect(result.current).toBe(START);
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current).toBe(START);
  });

  it('ticks at the given interval while enabled', () => {
    const { result } = renderHook(() => useNow(1000, true));

    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(result.current).toBe(START);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(START + 1000);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current).toBe(START + 3000);
  });

  it('stops the timer when disabled and restarts it when enabled again', () => {
    const { result, rerender } = renderHook(({ enabled }) => useNow(1000, enabled), {
      initialProps: { enabled: true },
    });

    rerender({ enabled: false });
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current).toBe(START);

    rerender({ enabled: true });
    expect(vi.getTimerCount()).toBe(2);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current).toBe(START + 4000);
  });

  it('clears the timer on unmount', () => {
    const { unmount } = renderHook(() => useNow(1000, true));
    expect(vi.getTimerCount()).toBe(2);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('refreshes now right after it becomes enabled, before the first interval', () => {
    const { result, rerender } = renderHook(({ enabled }) => useNow(1000, enabled), {
      initialProps: { enabled: false },
    });
    act(() => {
      vi.setSystemTime(START + 7000);
    });
    expect(result.current).toBe(START);

    rerender({ enabled: true });
    act(() => {
      vi.advanceTimersByTime(0);
    });

    expect(result.current).toBe(START + 7000);
  });

  it('cancels the pending refresh when disabled before it fires', () => {
    const { result, rerender } = renderHook(({ enabled }) => useNow(1000, enabled), {
      initialProps: { enabled: false },
    });
    act(() => {
      vi.setSystemTime(START + 7000);
    });

    rerender({ enabled: true });
    rerender({ enabled: false });
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(0);
    });

    expect(result.current).toBe(START);
  });

  it('cancels the pending refresh on unmount without a state update', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { unmount } = renderHook(() => useNow(1000, true));
    unmount();
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
