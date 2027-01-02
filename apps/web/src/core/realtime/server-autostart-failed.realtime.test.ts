import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SERVER_AUTO_START_REASON_VALUES } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { useNotificationStore } from '../notifications/notification.store';
import { serverQueryKeys } from '../server/server.queries';

import { applyServerAutoStartFailed } from './server-autostart-failed.realtime';

const ID = '22222222-2222-4222-8222-222222222222';
const entries = () => useNotificationStore.getState().notifications;
const withName = () => {
  const client = new QueryClient();
  client.setQueryData(serverQueryKeys.list(), [{ id: ID, name: 'Namalsk' }]);
  return client;
};

describe('applyServerAutoStartFailed', () => {
  beforeEach(() => {
    useNotificationStore.setState({ notifications: [] });
    vi.spyOn(showToast, 'error');
  });

  it.each([
    ['gave_up', '"Namalsk": automatic restarts stopped', 'Automatic restarts stopped'],
    ['port_in_use', '"Namalsk": automatic start did not happen', 'Automatic start did not happen'],
  ])('adds a danger bell entry for %s, named or not', (reason, named, unnamed) => {
    applyServerAutoStartFailed(withName(), { serverId: ID, reason });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({
      id: `server.autostart.failed:${ID}`,
      severity: 'danger',
      title: named,
    });

    applyServerAutoStartFailed(new QueryClient(), { serverId: ID, reason });

    expect(entries()).toHaveLength(1);
    expect(entries()[0].title).toBe(unnamed);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it.each(SERVER_AUTO_START_REASON_VALUES)('explains %s in a sentence', reason => {
    applyServerAutoStartFailed(new QueryClient(), { serverId: ID, reason });

    expect(entries()[0].description).toMatch(/^\S+ .+\.$/);
  });

  it('tells the user to check the host for an answering port', () => {
    applyServerAutoStartFailed(new QueryClient(), { serverId: ID, reason: 'port_in_use' });

    expect(entries()[0].description).toMatch(/Check the host/);
  });

  it('ignores an invalid payload', () => {
    applyServerAutoStartFailed(new QueryClient(), { serverId: ID, reason: 'boom' });

    expect(entries()).toEqual([]);
  });
});
