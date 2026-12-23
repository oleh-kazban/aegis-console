import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { BackgroundTaskDto, ReplaceRealFolderItemDto } from '@aegis/api-contracts';
import { notifyApiError } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../../core/realtime/task-progress.realtime';

import { useModMutations } from './useModMutations';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW_ISO = '2026-12-23T10:00:00.000Z';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
);
vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: toast,
}));

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return { ...actual, notifySuccess: vi.fn(), notifyApiError: vi.fn() };
});

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: { ...actual.apiClient.mods, replaceRealFolders: vi.fn() },
    },
  };
});

const task: BackgroundTaskDto = {
  id: '33333333-3333-4333-8333-333333333333',
  kind: 'mod_download',
  serverId: SERVER_ID,
  label: 'Downloading',
  state: 'running',
  progress: { percent: 0, phase: 'downloading' },
  message: null,
  errorCode: null,
  startedAt: NOW_ISO,
  finishedAt: null,
};

const item = (
  name: string,
  outcome: ReplaceRealFolderItemDto['outcome'],
  extra: Partial<ReplaceRealFolderItemDto> = {},
): ReplaceRealFolderItemDto => ({
  modId: `id-${name}`,
  name,
  folderName: `@${name}`,
  outcome,
  ...extra,
});

describe('useModMutations replaceRealFoldersMutation', () => {
  let queryClient: QueryClient;
  let invalidate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  const run = async (
    response: Awaited<ReturnType<typeof apiClient.mods.replaceRealFolders>>,
    remaining = 0,
  ) => {
    vi.mocked(apiClient.mods.replaceRealFolders).mockResolvedValue(response);
    const onReplaced = vi.fn();
    const { result } = renderHook(() => useModMutations(SERVER_ID, { onReplaced }), { wrapper });
    act(() =>
      result.current.replaceRealFoldersMutation.mutate({ modIds: ['id-A', 'id-B'], remaining }),
    );
    await waitFor(() => expect(result.current.replaceRealFoldersMutation.isIdle).toBe(false));
    await waitFor(() => expect(result.current.replaceRealFoldersMutation.isPending).toBe(false));
    return { onReplaced };
  };

  it('sends the ids and shows one green toast when every folder was replaced', async () => {
    const { onReplaced } = await run({ results: [item('A', 'replaced'), item('B', 'replaced')] });

    expect(apiClient.mods.replaceRealFolders).toHaveBeenCalledWith(SERVER_ID, {
      modIds: ['id-A', 'id-B'],
    });
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('2 folders backed up and replaced', undefined);
    expect(toast.error).not.toHaveBeenCalled();
    expect(onReplaced).toHaveBeenCalledTimes(1);
  });

  it('refreshes the mods list and the tasks query on success', async () => {
    await run({ results: [item('A', 'replaced')] });

    const keys = invalidate.mock.calls.map(call => (call[0] as { queryKey: unknown }).queryKey);
    expect(keys).toContainEqual(TASKS_QUERY_KEY);
    expect(keys.length).toBeGreaterThanOrEqual(2);
  });

  it('adds the download-started wording to the green toast when a task started', async () => {
    await run({
      results: [item('A', 'replaced'), item('B', 'awaiting_download')],
      task,
    });

    expect(toast.success).toHaveBeenCalledWith(
      '2 folders backed up and replaced',
      'Download started for 1 mods.',
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('mentions a skipped mod with neither reason nor failure in the green toast', async () => {
    await run({ results: [item('A', 'replaced'), item('B', 'skipped')] });

    expect(toast.success).toHaveBeenCalledWith('1 folders backed up and replaced', '1 skipped');
  });

  it('shows one red toast with the failure reasons grouped by reason', async () => {
    await run({
      results: [
        item('A', 'failed', { reason: 'Linking failed (EPERM)' }),
        item('B', 'failed', { reason: 'Linking failed (EPERM)' }),
        item('C', 'failed', { reasonCode: 'BACKUP_FAILED' }),
        item('D', 'replaced'),
      ],
    });

    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
    const [title, body] = toast.error.mock.calls[0] ?? [];
    expect(title).toBe('Some folders were not replaced');
    expect(body).toBe(
      '1 folders backed up and replaced\n2 mods: Linking failed (EPERM)\n1 mods: BACKUP_FAILED',
    );
  });

  it('counts skipped mods that carry a reason as failures and lists the skipped total', async () => {
    await run({
      results: [item('A', 'skipped', { reason: 'not a real folder' }), item('B', 'replaced')],
    });

    const [, body] = toast.error.mock.calls[0] ?? [];
    expect(body).toBe('1 folders backed up and replaced\n1 mods: not a real folder\n1 skipped');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows a red toast when every mod was skipped with a reason', async () => {
    await run({
      results: [
        item('A', 'skipped', {
          reasonCode: 'MOD_NOT_FOUND',
          reason: 'the mod is not on this server',
        }),
        item('B', 'skipped', {
          reasonCode: 'MOD_NOT_FOUND',
          reason: 'the mod is not on this server',
        }),
      ],
    });

    expect(toast.success).not.toHaveBeenCalled();
    const [, body] = toast.error.mock.calls[0] ?? [];
    expect(body).toBe('2 mods: the mod is not on this server\n2 skipped');
  });

  it('shows a red toast with the download error when the download could not start', async () => {
    await run({
      results: [item('A', 'awaiting_download')],
      downloadError: 'Another SteamCMD task is running.',
    });

    expect(toast.success).not.toHaveBeenCalled();
    const [, body] = toast.error.mock.calls[0] ?? [];
    expect(body).toBe('1 folders backed up and replaced\nAnother SteamCMD task is running.');
  });

  it('adds the remaining count to the green toast', async () => {
    await run({ results: [item('A', 'replaced'), item('B', 'replaced')] }, 5);

    expect(toast.success).toHaveBeenCalledWith(
      '2 folders backed up and replaced',
      '5 more real folders remain.',
    );
  });

  it('adds the remaining count to the red toast, after the failures', async () => {
    await run({ results: [item('A', 'failed', { reason: 'boom' }), item('B', 'replaced')] }, 5);

    const [, body] = toast.error.mock.calls[0] ?? [];
    expect(body).toBe(
      '1 folders backed up and replaced\n1 mods: boom\n5 more real folders remain.',
    );
  });

  it('starts the red toast without a success line when nothing was replaced', async () => {
    await run({ results: [item('A', 'failed', { reason: 'boom' })] });

    const [, body] = toast.error.mock.calls[0] ?? [];
    expect(body).toBe('1 mods: boom');
  });

  it('reports a request failure through notifyApiError, closes the dialog and shows no toast', async () => {
    const error = new Error('locked');
    vi.mocked(apiClient.mods.replaceRealFolders).mockRejectedValue(error);
    const onReplaced = vi.fn();
    const { result } = renderHook(() => useModMutations(SERVER_ID, { onReplaced }), { wrapper });

    act(() => result.current.replaceRealFoldersMutation.mutate({ modIds: ['id-A'], remaining: 0 }));

    await waitFor(() =>
      expect(notifyApiError).toHaveBeenCalledWith(error, 'Could not back up and replace folders'),
    );
    expect(onReplaced).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('works without an onReplaced callback', async () => {
    vi.mocked(apiClient.mods.replaceRealFolders).mockResolvedValue({
      results: [item('A', 'replaced')],
    });
    const { result } = renderHook(() => useModMutations(SERVER_ID), { wrapper });

    act(() => result.current.replaceRealFoldersMutation.mutate({ modIds: ['id-A'], remaining: 0 }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });
});
