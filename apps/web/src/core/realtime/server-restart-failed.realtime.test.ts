import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { showToast } from '@aegis/ui';

import { useNotificationStore } from '../notifications/notification.store';
import { serverQueries, serverQueryKeys } from '../server/server.queries';

import { applyServerRestartFailed } from './server-restart-failed.realtime';

const ID = '22222222-2222-4222-8222-222222222222';

describe('applyServerRestartFailed', () => {
  it('keeps the failure and its phase for that server', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T18:05:00.000Z'));
    try {
      const queryClient = new QueryClient();
      applyServerRestartFailed(queryClient, {
        serverId: ID,
        phase: 'start',
        errorCode: 'SERVER_START_FAILED',
        message: 'ENOENT',
      });
      expect(queryClient.getQueryData(serverQueryKeys.restartFailure(ID))).toEqual({
        phase: 'start',
        errorCode: 'SERVER_START_FAILED',
        message: 'ENOENT',
        at: '2026-11-17T18:05:00.000Z',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['not an object', 42],
    ['unknown phase', { serverId: ID, phase: 'boot', errorCode: 'X', message: 'y' }],
    ['missing phase', { serverId: ID, errorCode: 'X', message: 'y' }],
  ])('ignores an invalid payload (%s)', (_label, payload) => {
    const queryClient = new QueryClient();
    applyServerRestartFailed(queryClient, payload);
    expect(queryClient.getQueryData(serverQueryKeys.restartFailure(ID))).toBeUndefined();
  });

  it('is a client-only cache entry that starts empty and never fetches', async () => {
    const options = serverQueries.restartFailure(ID);
    expect(options.initialData).toBeNull();
    const queryFn = options.queryFn as () => unknown;
    await expect(Promise.resolve(queryFn())).resolves.toBeNull();
  });
});

/**
 * Q1 / R-NTF-2: the failure also lands in the bell through notifyBackground, never as a toast.
 * Assumed: the bell id is `server.restart.failed:<serverId>`, so a repeat for one server replaces its entry
 * and two servers keep two entries. Severity is 'danger'; title and description are non-empty.
 */
describe('applyServerRestartFailed bell entry', () => {
  const OTHER_ID = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    useNotificationStore.setState({ notifications: [] });
    vi.spyOn(showToast, 'error');
    vi.spyOn(showToast, 'warning');
    vi.spyOn(showToast, 'info');
    vi.spyOn(showToast, 'success');
  });

  it('adds one unread danger entry for the server and raises no toast', () => {
    applyServerRestartFailed(new QueryClient(), {
      serverId: ID,
      phase: 'start',
      errorCode: 'SERVER_START_FAILED',
      message: 'ENOENT',
    });

    const entries = useNotificationStore.getState().notifications;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'server.restart.failed:' + ID,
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
    applyServerRestartFailed(queryClient, {
      serverId: ID,
      phase: 'start',
      errorCode: 'SERVER_START_FAILED',
      message: 'ENOENT',
    });
    useNotificationStore.getState().markAsRead('server.restart.failed:' + ID);
    applyServerRestartFailed(queryClient, {
      serverId: ID,
      phase: 'start',
      errorCode: 'SERVER_START_FAILED',
      message: 'again',
    });
    applyServerRestartFailed(queryClient, {
      serverId: OTHER_ID,
      phase: 'start',
      errorCode: 'SERVER_START_FAILED',
      message: 'ENOENT',
    });

    const entries = useNotificationStore.getState().notifications;
    expect(entries.map(entry => entry.id).sort()).toEqual(
      ['server.restart.failed:' + ID, 'server.restart.failed:' + OTHER_ID].sort(),
    );
    expect(entries.find(entry => entry.id === 'server.restart.failed:' + ID)?.read).toBe(false);
  });

  it.each([
    ['not an object', 'boom'],
    ['bad id', { serverId: 'nope', phase: 'start', errorCode: 'X', message: 'y' }],
  ])('adds no entry for an invalid payload (%s)', (_label, payload) => {
    applyServerRestartFailed(new QueryClient(), payload);

    expect(useNotificationStore.getState().notifications).toEqual([]);
  });
});
