import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { showToast } from '@aegis/ui';

import { useNotificationStore } from '../notifications/notification.store';
import { serverQueries, serverQueryKeys } from '../server/server.queries';

import { applyServerStopFailed } from './server-stop-failed.realtime';

const ID = '22222222-2222-4222-8222-222222222222';

describe('applyServerStopFailed', () => {
  it('keeps the failure for that server with the time it arrived', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T18:05:00.000Z'));
    try {
      const queryClient = new QueryClient();
      applyServerStopFailed(queryClient, {
        serverId: ID,
        errorCode: 'SERVER_RCON_UNREACHABLE',
        message: 'No RCON login response.',
      });
      expect(queryClient.getQueryData(serverQueryKeys.stopFailure(ID))).toEqual({
        errorCode: 'SERVER_RCON_UNREACHABLE',
        message: 'No RCON login response.',
        at: '2026-11-17T18:05:00.000Z',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['not an object', 'boom'],
    ['bad id', { serverId: 'nope', errorCode: 'X', message: 'y' }],
    ['missing message', { serverId: ID, errorCode: 'X' }],
  ])('ignores an invalid payload (%s)', (_label, payload) => {
    const queryClient = new QueryClient();
    applyServerStopFailed(queryClient, payload);
    expect(queryClient.getQueryData(serverQueryKeys.stopFailure(ID))).toBeUndefined();
  });

  it('is a client-only cache entry that starts empty and never fetches', async () => {
    const options = serverQueries.stopFailure(ID);
    expect(options.initialData).toBeNull();
    expect(options.staleTime).toBe(Infinity);
    const queryFn = options.queryFn as () => unknown;
    await expect(Promise.resolve(queryFn())).resolves.toBeNull();
  });
});

/**
 * Q1 / R-NTF-2: the failure also lands in the bell through notifyBackground, never as a toast.
 * Assumed: the bell id is `server.stop.failed:<serverId>`, so a repeat for one server replaces its entry
 * and two servers keep two entries. Severity is 'danger'; title and description are non-empty.
 */
describe('applyServerStopFailed bell entry', () => {
  const OTHER_ID = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    useNotificationStore.setState({ notifications: [] });
    vi.spyOn(showToast, 'error');
    vi.spyOn(showToast, 'warning');
    vi.spyOn(showToast, 'info');
    vi.spyOn(showToast, 'success');
  });

  it('adds one unread danger entry for the server and raises no toast', () => {
    applyServerStopFailed(new QueryClient(), {
      serverId: ID,
      errorCode: 'SERVER_RCON_UNREACHABLE',
      message: 'No RCON login response.',
    });

    const entries = useNotificationStore.getState().notifications;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'server.stop.failed:' + ID,
      severity: 'danger',
      read: false,
    });
    expect(entries[0].title.length).toBeGreaterThan(0);
    expect(entries[0].description?.length ?? 0).toBeGreaterThan(0);
    expect(showToast.error).not.toHaveBeenCalled();
    expect(showToast.warning).not.toHaveBeenCalled();
    expect(showToast.info).not.toHaveBeenCalled();
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('replaces the entry when the same server fails again, and keeps a second server apart', () => {
    const queryClient = new QueryClient();
    applyServerStopFailed(queryClient, {
      serverId: ID,
      errorCode: 'SERVER_RCON_UNREACHABLE',
      message: 'No RCON login response.',
    });
    useNotificationStore.getState().markAsRead('server.stop.failed:' + ID);
    applyServerStopFailed(queryClient, {
      serverId: ID,
      errorCode: 'SERVER_RCON_UNREACHABLE',
      message: 'again',
    });
    applyServerStopFailed(queryClient, {
      serverId: OTHER_ID,
      errorCode: 'SERVER_RCON_UNREACHABLE',
      message: 'No RCON login response.',
    });

    const entries = useNotificationStore.getState().notifications;
    expect(entries.map(entry => entry.id).sort()).toEqual(
      ['server.stop.failed:' + ID, 'server.stop.failed:' + OTHER_ID].sort(),
    );
    expect(entries.find(entry => entry.id === 'server.stop.failed:' + ID)?.read).toBe(false);
  });

  it.each([
    ['not an object', 'boom'],
    ['bad id', { serverId: 'nope', errorCode: 'X', message: 'y' }],
  ])('adds no entry for an invalid payload (%s)', (_label, payload) => {
    applyServerStopFailed(new QueryClient(), payload);

    expect(useNotificationStore.getState().notifications).toEqual([]);
  });
});
