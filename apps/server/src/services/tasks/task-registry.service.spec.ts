import { describe, expect, it, vi } from 'vitest';

import { TASK_PROGRESS_EVENT } from '@aegis/api-contracts';

import { BackgroundTaskRegistry } from './task-registry.service';

describe('BackgroundTaskRegistry', () => {
  it('runs a task, broadcasts progress, and releases the single-flight lock on completion', async () => {
    const broadcast = vi.fn();
    const registry = new BackgroundTaskRegistry({ broadcast });

    let finishTask!: () => void;
    const task = registry.startSteamCmdTask({
      kind: 'mod_download',
      serverId: 'srv-1',
      label: 'Download CF',
      run: async ctx => {
        ctx.updateProgress({ percent: 50, phase: 'downloading' }, 'Downloading CF');
        await new Promise<void>(resolve => {
          finishTask = resolve;
        });
        return 'Downloaded CF';
      },
    });

    expect(task.state).toBe('running');
    expect(registry.isSteamCmdBusy()).toBe(true);

    expect(() =>
      registry.startSteamCmdTask({
        kind: 'server_update',
        serverId: 'srv-1',
        label: 'Update server',
        run: async () => undefined,
      }),
    ).toThrowError(/already running/i);

    await Promise.resolve();
    finishTask();
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(registry.isSteamCmdBusy()).toBe(false);
    expect(registry.get(task.id)?.state).toBe('succeeded');
    expect(broadcast).toHaveBeenCalledWith(TASK_PROGRESS_EVENT, expect.anything());
  });

  it('cancels a running task via AbortSignal', async () => {
    const broadcast = vi.fn();
    const registry = new BackgroundTaskRegistry({ broadcast });

    const task = registry.startSteamCmdTask({
      kind: 'server_verify',
      serverId: 'srv-1',
      label: 'Verify server',
      run: async ctx => {
        await new Promise<void>(resolve => {
          ctx.signal.addEventListener('abort', () => resolve(), { once: true });
        });
      },
    });

    expect(registry.cancel(task.id)).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(registry.get(task.id)?.state).toBe('cancelled');
    expect(registry.isSteamCmdBusy()).toBe(false);
  });
});
