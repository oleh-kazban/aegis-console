import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { serverQueryKeys } from '@aegis/web/core';

import { moduleQueryKey } from '../../core/modules/module-query-key';

import { serverConfigQueryKeys } from './components/server-config/server-config.queries';
import { invalidateServerChanged, removeServerQueries } from './server-cache';

const ID = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

function seededClient() {
  const queryClient = new QueryClient();
  const keys = {
    list: serverQueryKeys.list(),
    detail: serverQueryKeys.detail(ID),
    launch: serverQueryKeys.launchCommand(ID),
    modules: serverQueryKeys.modules(ID),
    otherModules: serverQueryKeys.modules(OTHER),
    tactical: moduleQueryKey(ID, 'world', 'tactical'),
    otherTactical: moduleQueryKey(OTHER, 'world', 'tactical'),
    cfg: serverConfigQueryKeys.serverDz(ID),
    revisions: serverConfigQueryKeys.revisions(ID),
    otherDetail: serverQueryKeys.detail(OTHER),
    otherLaunch: serverQueryKeys.launchCommand(OTHER),
    otherCfg: serverConfigQueryKeys.serverDz(OTHER),
  };
  for (const key of Object.values(keys)) {
    queryClient.setQueryData(key, { seeded: true });
  }
  return { queryClient, keys };
}

describe('invalidateServerChanged', () => {
  it('marks the list, the detail and every config query of that server stale', async () => {
    const { queryClient, keys } = seededClient();

    await invalidateServerChanged(queryClient, ID);

    expect(queryClient.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(keys.cfg)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(keys.revisions)?.isInvalidated).toBe(true);
  });

  it('marks the module list and the tactical map of that server only stale', async () => {
    const { queryClient, keys } = seededClient();

    await invalidateServerChanged(queryClient, ID);

    expect(queryClient.getQueryState(keys.modules)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(keys.tactical)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(keys.otherModules)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(keys.otherTactical)?.isInvalidated).toBe(false);
  });

  it('leaves other servers and the launch command alone', async () => {
    const { queryClient, keys } = seededClient();

    await invalidateServerChanged(queryClient, ID);

    expect(queryClient.getQueryState(keys.otherDetail)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(keys.otherCfg)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(keys.otherLaunch)?.isInvalidated).toBe(false);
  });

  it('reloads a watched config query and resolves once it has reloaded', async () => {
    const { queryClient, keys } = seededClient();
    const queryFn = vi.fn().mockResolvedValue({ seeded: false });
    const unsubscribe = new QueryObserver(queryClient, {
      queryKey: keys.cfg,
      queryFn,
      staleTime: Infinity,
    }).subscribe(() => undefined);

    await invalidateServerChanged(queryClient, ID);

    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(keys.cfg)).toEqual({ seeded: false });
    unsubscribe();
  });
});

describe('removeServerQueries', () => {
  it('removes the detail, the launch command and the config queries of that server', () => {
    const { queryClient, keys } = seededClient();

    removeServerQueries(queryClient, ID);

    expect(queryClient.getQueryState(keys.detail)).toBeUndefined();
    expect(queryClient.getQueryState(keys.launch)).toBeUndefined();
    expect(queryClient.getQueryState(keys.modules)).toBeUndefined();
    expect(queryClient.getQueryState(keys.cfg)).toBeUndefined();
    expect(queryClient.getQueryState(keys.revisions)).toBeUndefined();
  });

  it('keeps the list and the queries of other servers', () => {
    const { queryClient, keys } = seededClient();

    removeServerQueries(queryClient, ID);

    expect(queryClient.getQueryState(keys.list)).toBeDefined();
    expect(queryClient.getQueryState(keys.otherDetail)).toBeDefined();
    expect(queryClient.getQueryState(keys.otherLaunch)).toBeDefined();
    expect(queryClient.getQueryState(keys.otherCfg)).toBeDefined();
    expect(queryClient.getQueryState(keys.otherModules)).toBeDefined();
  });

  it('does not refetch anything for the deleted server', async () => {
    const { queryClient, keys } = seededClient();
    const queryFn = vi.fn().mockResolvedValue({ seeded: false });
    const unsubscribe = new QueryObserver(queryClient, {
      queryKey: keys.detail,
      queryFn,
      staleTime: Infinity,
    }).subscribe(() => undefined);

    removeServerQueries(queryClient, ID);
    await Promise.resolve();

    expect(queryFn).not.toHaveBeenCalled();
    unsubscribe();
  });
});
