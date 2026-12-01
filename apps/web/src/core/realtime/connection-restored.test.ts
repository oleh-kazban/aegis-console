import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { applyRealtimeStateChange } from './connection-restored';
import type { RealtimeState } from './realtime-connection';

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const notifyRestored = vi.fn();
  const outage = { reset: vi.fn() };
  const refetch = vi.spyOn(queryClient, 'refetchQueries');
  const apply = (previous: RealtimeState, next: RealtimeState) =>
    applyRealtimeStateChange({ previous, next, queryClient, notifyRestored, outage } as never);
  return { queryClient, notifyRestored, outage, refetch, apply };
}

describe('applyRealtimeStateChange', () => {
  it('toasts once, resets the outage gate and refetches when the connection comes back', () => {
    const { notifyRestored, outage, refetch, apply } = setup();

    apply('reconnecting', 'open');

    expect(notifyRestored).toHaveBeenCalledTimes(1);
    expect(outage.reset).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('refetches only active queries that are in the error state', async () => {
    const { queryClient, apply } = setup();
    const okFn = vi.fn().mockResolvedValue('fine');
    const badFn = vi.fn().mockRejectedValue(new Error('down'));
    const unsubscribers = [
      new QueryObserver(queryClient, { queryKey: ['ok'], queryFn: okFn }).subscribe(
        () => undefined,
      ),
      new QueryObserver(queryClient, { queryKey: ['bad'], queryFn: badFn }).subscribe(
        () => undefined,
      ),
    ];
    await vi.waitFor(() => expect(queryClient.getQueryState(['bad'])?.status).toBe('error'));
    await vi.waitFor(() => expect(queryClient.getQueryState(['ok'])?.status).toBe('success'));

    apply('reconnecting', 'open');

    await vi.waitFor(() => expect(badFn).toHaveBeenCalledTimes(2));
    expect(okFn).toHaveBeenCalledTimes(1);
    unsubscribers.forEach(unsubscribe => unsubscribe());
  });

  it('does not refetch an errored query that nothing is watching', async () => {
    const { queryClient, apply } = setup();
    const badFn = vi.fn().mockRejectedValue(new Error('down'));
    await queryClient.fetchQuery({ queryKey: ['inactive'], queryFn: badFn }).catch(() => undefined);

    apply('reconnecting', 'open');
    await Promise.resolve();

    expect(badFn).toHaveBeenCalledTimes(1);
  });

  it.each<[RealtimeState, RealtimeState]>([
    ['connecting', 'open'],
    ['closed', 'open'],
    ['open', 'reconnecting'],
    ['open', 'closed'],
    ['reconnecting', 'closed'],
    ['reconnecting', 'connecting'],
  ])('does nothing for %s -> %s', (previous, next) => {
    const { notifyRestored, outage, refetch, apply } = setup();

    apply(previous, next);

    expect(notifyRestored).not.toHaveBeenCalled();
    expect(outage.reset).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
  });
});
