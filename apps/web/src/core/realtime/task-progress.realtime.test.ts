import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BackgroundTaskDto, BackgroundTasksListResponseDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { modsQueryKeys } from '../../features/mods/mods.queries';
import { serverConfigQueryKeys } from '../../features/server-settings/components/server-config/server-config.queries';
import { i18n } from '../i18n';
import { serverQueryKeys } from '../server/server.queries';

import { applyTaskProgress, TASKS_QUERY_KEY } from './task-progress.realtime';

// The dedupe set is module-level, so every test uses its own task id.
let counter = 0;
function newId(): string {
  counter += 1;
  return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
}

function task(overrides: Partial<BackgroundTaskDto> = {}): BackgroundTaskDto {
  return {
    id: newId(),
    kind: 'mod_download',
    serverId: null,
    label: 'Download mods',
    state: 'running',
    progress: { percent: null, phase: 'working' },
    message: null,
    errorCode: null,
    startedAt: '2026-12-22T10:00:00.000Z',
    finishedAt: null,
    ...overrides,
  } as BackgroundTaskDto;
}

describe('applyTaskProgress end toasts', () => {
  beforeEach(() => {
    vi.spyOn(showToast, 'error').mockImplementation(() => undefined as never);
    vi.spyOn(showToast, 'success').mockImplementation(() => undefined as never);
    vi.spyOn(showToast, 'warning').mockImplementation(() => undefined as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('raises one warning toast and no green toast when a task succeeds with partial true', () => {
    applyTaskProgress(new QueryClient(), {
      task: task({ state: 'succeeded', partial: true, message: '2 of 3 downloaded' }),
    });

    expect(showToast.warning).toHaveBeenCalledTimes(1);
    expect(showToast.warning).toHaveBeenCalledWith(
      i18n.t('shell.tasks.partialTitle'),
      '2 of 3 downloaded',
    );
    expect(showToast.success).not.toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('raises the green toast when partial is false', () => {
    applyTaskProgress(new QueryClient(), { task: task({ state: 'succeeded', partial: false }) });

    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(showToast.warning).not.toHaveBeenCalled();
  });

  it('raises the red toast, not the warning, for a failed task flagged partial', () => {
    applyTaskProgress(new QueryClient(), { task: task({ state: 'failed', partial: true }) });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(showToast.warning).not.toHaveBeenCalled();
  });

  it('toasts a partial task id once when the terminal event repeats', () => {
    const qc = new QueryClient();
    const t = task({ state: 'succeeded', partial: true });
    applyTaskProgress(qc, { task: t });
    applyTaskProgress(qc, { task: t });

    expect(showToast.warning).toHaveBeenCalledTimes(1);
  });

  it('raises one red toast with the task message when a task fails', () => {
    const t = task({ state: 'failed', message: 'Disk full' });
    applyTaskProgress(new QueryClient(), { task: t });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(showToast.error).toHaveBeenCalledWith(i18n.t('shell.tasks.failedTitle'), 'Disk full');
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('falls back to the label when a failed task has no message', () => {
    applyTaskProgress(new QueryClient(), {
      task: task({ state: 'failed', label: 'Update server' }),
    });

    expect(showToast.error).toHaveBeenCalledWith(
      i18n.t('shell.tasks.failedTitle'),
      'Update server',
    );
  });

  it('raises one green toast when a task succeeds', () => {
    applyTaskProgress(new QueryClient(), {
      task: task({ state: 'succeeded', message: 'All done' }),
    });

    expect(showToast.success).toHaveBeenCalledTimes(1);
    expect(showToast.success).toHaveBeenCalledWith(
      i18n.t('shell.tasks.succeededTitle'),
      'All done',
    );
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('raises no end toast for running and cancelled', () => {
    const qc = new QueryClient();
    applyTaskProgress(qc, { task: task({ state: 'running' }) });
    applyTaskProgress(qc, { task: task({ state: 'cancelled' }) });

    expect(showToast.error).not.toHaveBeenCalled();
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('toasts a task id once even when the terminal event repeats', () => {
    const qc = new QueryClient();
    const t = task({ state: 'failed' });
    applyTaskProgress(qc, { task: t });
    applyTaskProgress(qc, { task: t });
    applyTaskProgress(qc, { task: { ...t, message: 'later' } });

    expect(showToast.error).toHaveBeenCalledTimes(1);
  });

  it('toasts each different task id once', () => {
    const qc = new QueryClient();
    applyTaskProgress(qc, { task: task({ state: 'failed' }) });
    applyTaskProgress(qc, { task: task({ state: 'failed' }) });
    applyTaskProgress(qc, { task: task({ state: 'succeeded' }) });

    expect(showToast.error).toHaveBeenCalledTimes(2);
    expect(showToast.success).toHaveBeenCalledTimes(1);
  });

  it('still toasts at the end after earlier running events for the same id', () => {
    const qc = new QueryClient();
    const t = task({ state: 'running' });
    applyTaskProgress(qc, { task: t });
    applyTaskProgress(qc, { task: { ...t, state: 'succeeded' } });

    expect(showToast.success).toHaveBeenCalledTimes(1);
  });

  it('ignores an invalid payload', () => {
    applyTaskProgress(new QueryClient(), { task: { state: 'failed' } });

    expect(showToast.error).not.toHaveBeenCalled();
  });
});

describe('applyTaskProgress cache', () => {
  beforeEach(() => {
    vi.spyOn(showToast, 'error').mockImplementation(() => undefined as never);
    vi.spyOn(showToast, 'success').mockImplementation(() => undefined as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('adds a new task and replaces an existing one in the list cache', () => {
    const qc = new QueryClient();
    const t = task();
    applyTaskProgress(qc, { task: t });
    applyTaskProgress(qc, { task: { ...t, state: 'cancelled' } });

    const data = qc.getQueryData<BackgroundTasksListResponseDto>(TASKS_QUERY_KEY);
    expect(data?.tasks).toHaveLength(1);
    expect(data?.tasks[0]?.state).toBe('cancelled');
  });

  it('invalidates server mods and update status for a finished task with a server id', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    applyTaskProgress(qc, { task: task({ state: 'succeeded', serverId: 'srv-1' }) });

    expect(spy).toHaveBeenCalledWith({ queryKey: modsQueryKeys.list('srv-1') });
    expect(modsQueryKeys.list('srv-1')).toEqual(['mods', 'list', 'srv-1']);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['server-update-status', 'srv-1'] });
  });

  it('does not invalidate while running or without a server id', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    applyTaskProgress(qc, { task: task({ state: 'running', serverId: 'srv-1' }) });
    applyTaskProgress(qc, { task: task({ state: 'succeeded', serverId: null }) });

    expect(spy).not.toHaveBeenCalled();
  });
});

describe('applyTaskProgress module detection', () => {
  it('refreshes the module list of the server when its download finishes', () => {
    vi.spyOn(showToast, 'success').mockImplementation(() => undefined as never);
    const qc = new QueryClient();
    qc.setQueryData(serverQueryKeys.modules('a'), {});
    qc.setQueryData(serverQueryKeys.modules('b'), {});

    applyTaskProgress(qc, { task: task({ state: 'succeeded', serverId: 'a' }) });

    expect(qc.getQueryState(serverQueryKeys.modules('a'))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(serverQueryKeys.modules('b'))?.isInvalidated).toBe(false);
    vi.restoreAllMocks();
  });
});

describe('restore and wipe task outcomes', () => {
  beforeEach(() => {
    vi.spyOn(showToast, 'error').mockImplementation(() => undefined as never);
    vi.spyOn(showToast, 'success').mockImplementation(() => undefined as never);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en-US');
  });

  it.each([
    ['server_restore', 'Backup restored', 'The server files match the backup.'],
    ['server_wipe', 'World wiped', 'The previous world is in the "Before wipe" backup.'],
  ] as const)('announces a finished %s', (kind, title, description) => {
    applyTaskProgress(new QueryClient(), { task: task({ kind, state: 'succeeded' }) });

    expect(showToast.success).toHaveBeenCalledWith(title, description);
  });

  it.each([
    ['en-US', 'File Change Failed'],
    ['uk-UA', 'Не вдалося змінити файли'],
  ])('translates a failed task by code and params in %s', async (language, title) => {
    await i18n.changeLanguage(language);

    applyTaskProgress(new QueryClient(), {
      task: task({
        kind: 'server_restore',
        state: 'failed',
        errorCode: 'SERVER_SWAP_FAILED',
        errorParams: { path: 'profiles/a.json' },
        message: 'server text',
      }),
    });

    expect(showToast.error).toHaveBeenCalledWith(title, expect.stringContaining('profiles/a.json'));
  });

  it.each([
    ['en-US', 'Backup Refused: Link Inside a Folder'],
    ['uk-UA', 'Копіювання відхилено: посилання всередині теки'],
  ])('translates a failed backup by code with the path in %s', async (language, title) => {
    await i18n.changeLanguage(language);

    applyTaskProgress(new QueryClient(), {
      task: task({
        kind: 'server_backup',
        state: 'failed',
        errorCode: 'SERVER_BACKUP_NESTED_LINK',
        errorParams: { path: 'profiles/linked' },
        message: 'server text',
      }),
    });

    expect(showToast.error).toHaveBeenCalledWith(title, expect.stringContaining('profiles/linked'));
  });

  it('keeps the server message for a failed wipe without a code', () => {
    applyTaskProgress(new QueryClient(), {
      task: task({ kind: 'server_wipe', state: 'failed', message: 'server text' }),
    });

    expect(showToast.error).toHaveBeenCalledWith(i18n.t('shell.tasks.failedTitle'), 'server text');
  });

  it.each(['server_backup', 'server_restore', 'server_wipe'] as const)(
    'reloads the backup list when a %s ends',
    kind => {
      const queryClient = new QueryClient();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      applyTaskProgress(queryClient, {
        task: task({ kind, state: 'failed', serverId: 'srv-1' }),
      });

      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['server-backups', 'srv-1'] });
    },
  );

  it('reloads the servers and their settings after a restore', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    applyTaskProgress(queryClient, {
      task: task({ kind: 'server_restore', state: 'succeeded', serverId: 'srv-1' }),
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: serverQueryKeys.all });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: serverConfigQueryKeys.server('srv-1') });
  });
});

describe('a server update that could not start SteamCMD', () => {
  beforeEach(() => {
    vi.spyOn(showToast, 'error').mockImplementation(() => undefined as never);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en-US');
  });

  const failed = (errorCode: string) =>
    task({ kind: 'server_update', state: 'failed', errorCode, message: 'server text' });

  it.each([
    ['en-US', 'SteamCMD Could Not Start', /could not start the SteamCMD program/],
    ['uk-UA', 'Не вдалося запустити SteamCMD', /не змогла запустити програму SteamCMD/],
  ])('shows the translated text in %s', async (language, title, description) => {
    await i18n.changeLanguage(language);

    applyTaskProgress(new QueryClient(), { task: failed('STEAMCMD_START_FAILED') });

    expect(showToast.error).toHaveBeenCalledExactlyOnceWith(
      title,
      expect.stringMatching(description),
    );
  });

  it('keeps the server message for another server_update failure', () => {
    applyTaskProgress(new QueryClient(), { task: failed('INTERNAL_SERVER_ERROR') });

    expect(showToast.error).toHaveBeenCalledExactlyOnceWith(
      i18n.t('shell.tasks.failedTitle'),
      'server text',
    );
  });
});
