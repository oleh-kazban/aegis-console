import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
    ).toThrow(/already running/i);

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

  describe('lookup and history', () => {
    const quick = (registry: BackgroundTaskRegistry, label: string) =>
      registry.startSteamCmdTask({
        kind: 'mod_download',
        serverId: null,
        label,
        run: async () => undefined,
      });

    it('lists tasks newest first', async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
        const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
        const first = quick(registry, 'first');
        await vi.advanceTimersByTimeAsync(1000);
        const second = quick(registry, 'second');
        await vi.advanceTimersByTimeAsync(1000);

        expect(registry.list().map(task => task.id)).toEqual([second.id, first.id]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('reports the running SteamCMD task and none once it finished', async () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      expect(registry.getActiveSteamCmdTask()).toBeUndefined();

      let release!: () => void;
      const task = registry.startSteamCmdTask({
        kind: 'mod_download',
        serverId: null,
        label: 'active',
        run: () =>
          new Promise<void>(resolve => {
            release = resolve;
          }),
      });
      expect(registry.getActiveSteamCmdTask()?.id).toBe(task.id);

      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      release();
      await vi.waitFor(() => expect(registry.getActiveSteamCmdTask()).toBeUndefined());
    });

    it('does not cancel an unknown or an already finished task', async () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      expect(registry.cancel('missing')).toBe(false);

      const task = quick(registry, 'done');
      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('succeeded'));
      expect(registry.cancel(task.id)).toBe(false);
    });

    it('marks a task cancelled when its run rejects after the cancel', async () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const runStarted = vi.fn();
      const task = registry.startSteamCmdTask({
        kind: 'server_update',
        serverId: null,
        label: 'abortable',
        run: ctx =>
          new Promise<void>((_resolve, reject) => {
            runStarted();
            ctx.signal.addEventListener('abort', () => reject(new Error('aborted by user')), {
              once: true,
            });
          }),
      });
      await vi.waitFor(() => expect(runStarted).toHaveBeenCalled());

      registry.cancel(task.id);
      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('cancelled'));

      expect(registry.get(task.id)).toMatchObject({
        message: 'Task cancelled.',
        errorCode: null,
      });
      expect(registry.isSteamCmdBusy()).toBe(false);
    });

    it('keeps at most 30 tasks by dropping the oldest finished ones', async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
        const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
        const ids: string[] = [];
        for (let i = 0; i < 32; i += 1) {
          ids.push(quick(registry, `task ${i}`).id);
          await vi.advanceTimersByTimeAsync(1000);
        }

        expect(registry.list()).toHaveLength(30);
        expect(registry.get(ids[0])).toBeUndefined();
        expect(registry.get(ids[1])).toBeUndefined();
        expect(registry.get(ids[2])).toBeDefined();
        expect(registry.get(ids[31])).toBeDefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it('never drops a running task while trimming', async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
        const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
        for (let i = 0; i < 30; i += 1) {
          quick(registry, `task ${i}`);
          await vi.advanceTimersByTimeAsync(1000);
        }
        const running = registry.startSteamCmdTask({
          kind: 'mod_download',
          serverId: null,
          label: 'long',
          run: () => new Promise<void>(() => undefined),
        });

        expect(registry.list()).toHaveLength(30);
        expect(registry.get(running.id)?.state).toBe('running');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('isServerBlockedBySteamCmd', () => {
    const start = (serverId: string, workshopIds?: string[]) => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const settlers: ((error?: Error) => void)[] = [];
      const gate = new Promise<void>((resolve, reject) => {
        settlers.push(error => (error ? reject(error) : resolve()));
      });
      const task = registry.startSteamCmdTask({
        kind: 'mod_download',
        serverId,
        workshopIds,
        label: 'task',
        run: () => gate,
      });
      return { registry, task, finish: (error?: Error) => settlers[0](error) };
    };

    it('is false when no task runs', () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      expect(registry.isServerBlockedBySteamCmd('srv-1', ['1'])).toBe(false);
    });

    it('blocks the task own server', () => {
      const { registry } = start('srv-1');
      expect(registry.isServerBlockedBySteamCmd('srv-1', [])).toBe(true);
    });

    it('blocks a sibling server that uses one of the task workshop ids', () => {
      const { registry } = start('srv-1', ['1', '2']);
      expect(registry.isServerBlockedBySteamCmd('srv-2', ['2', '3'])).toBe(true);
    });

    it('does not block a sibling server with no shared workshop id', () => {
      const { registry } = start('srv-1', ['1']);
      expect(registry.isServerBlockedBySteamCmd('srv-2', ['3'])).toBe(false);
      expect(registry.isServerBlockedBySteamCmd('srv-2', [])).toBe(false);
    });

    it('does not block a sibling when the task carries no workshop ids', () => {
      const { registry } = start('srv-1');
      expect(registry.isServerBlockedBySteamCmd('srv-2', ['1'])).toBe(false);
    });

    it('stops blocking after success', async () => {
      const { registry, finish } = start('srv-1', ['1']);
      finish();
      await vi.waitFor(() => expect(registry.isSteamCmdBusy()).toBe(false));
      expect(registry.isServerBlockedBySteamCmd('srv-1', ['1'])).toBe(false);
    });

    it('stops blocking after failure', async () => {
      const { registry, finish } = start('srv-1', ['1']);
      finish(new Error('boom'));
      await vi.waitFor(() => expect(registry.isSteamCmdBusy()).toBe(false));
      expect(registry.isServerBlockedBySteamCmd('srv-1', ['1'])).toBe(false);
    });

    it('stops blocking after cancel', async () => {
      const { registry, task, finish } = start('srv-1', ['1']);
      registry.cancel(task.id);
      finish();
      await vi.waitFor(() => expect(registry.isSteamCmdBusy()).toBe(false));
      expect(registry.isServerBlockedBySteamCmd('srv-1', ['1'])).toBe(false);
    });

    it('stops blocking after the registry is closed', () => {
      const { registry } = start('srv-1', ['1']);
      registry.close();
      expect(registry.isServerBlockedBySteamCmd('srv-1', ['1'])).toBe(false);
    });

    describe('isWorkshopIdInUse', () => {
      it('is false when no task runs', () => {
        const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
        expect(registry.isWorkshopIdInUse('1')).toBe(false);
      });

      it('is true only for the ids the running task carries', () => {
        const { registry } = start('srv-1', ['1', '2']);
        expect(registry.isWorkshopIdInUse('1')).toBe(true);
        expect(registry.isWorkshopIdInUse('2')).toBe(true);
        expect(registry.isWorkshopIdInUse('3')).toBe(false);
      });

      it('is false when the running task carries no workshop ids', () => {
        const { registry } = start('srv-1');
        expect(registry.isWorkshopIdInUse('1')).toBe(false);
      });

      it('is false after success', async () => {
        const { registry, finish } = start('srv-1', ['1']);
        finish();
        await vi.waitFor(() => expect(registry.isSteamCmdBusy()).toBe(false));
        expect(registry.isWorkshopIdInUse('1')).toBe(false);
      });

      it('is false after failure', async () => {
        const { registry, finish } = start('srv-1', ['1']);
        finish(new Error('boom'));
        await vi.waitFor(() => expect(registry.isSteamCmdBusy()).toBe(false));
        expect(registry.isWorkshopIdInUse('1')).toBe(false);
      });

      it('is false after cancel', async () => {
        const { registry, task, finish } = start('srv-1', ['1']);
        registry.cancel(task.id);
        finish();
        await vi.waitFor(() => expect(registry.isSteamCmdBusy()).toBe(false));
        expect(registry.isWorkshopIdInUse('1')).toBe(false);
      });

      it('is false after the registry is closed', () => {
        const { registry } = start('srv-1', ['1']);
        registry.close();
        expect(registry.isWorkshopIdInUse('1')).toBe(false);
      });
    });
  });

  describe('start guard', () => {
    it('refuses the start when the guard throws: no task, lock free, error propagates', () => {
      const broadcast = vi.fn();
      const registry = new BackgroundTaskRegistry({ broadcast });
      const run = vi.fn(async () => undefined);
      const refusal = new Error('guard says no');

      expect(() =>
        registry.startSteamCmdTask({
          kind: 'server_update',
          serverId: 'srv-1',
          label: 'Update',
          guard: () => {
            throw refusal;
          },
          run,
        }),
      ).toThrow(refusal);

      expect(registry.isSteamCmdBusy()).toBe(false);
      expect(registry.list()).toHaveLength(0);
      expect(run).not.toHaveBeenCalled();
      expect(broadcast).not.toHaveBeenCalled();
    });

    it('calls the guard synchronously, before the run and before the task registers', () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const order: string[] = [];
      let busyInGuard: boolean | null = null;

      registry.startSteamCmdTask({
        kind: 'server_update',
        serverId: 'srv-1',
        label: 'Update',
        guard: () => {
          order.push('guard');
          busyInGuard = registry.isSteamCmdBusy();
        },
        run: async () => {
          order.push('run');
        },
      });
      order.push('after-start');

      expect(order.slice(0, 2)).toEqual(['guard', 'after-start']);
      expect(busyInGuard).toBe(false);
    });

    it('starts normally when the guard returns', async () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });

      const task = registry.startSteamCmdTask({
        kind: 'server_update',
        serverId: 'srv-1',
        label: 'Update',
        guard: () => undefined,
        run: async () => 'ok',
      });

      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('succeeded'));
    });
  });

  describe('partial outcome', () => {
    it('finishes succeeded with partial true, the message, and a broadcast carrying partial', async () => {
      const broadcast = vi.fn();
      const registry = new BackgroundTaskRegistry({ broadcast });

      const task = registry.startSteamCmdTask({
        kind: 'mod_batch_download',
        serverId: 'srv-1',
        label: 'Download',
        run: async () => ({ message: '2 of 3 downloaded', partial: true as const }),
      });
      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('succeeded'));

      expect(registry.get(task.id)).toMatchObject({
        state: 'succeeded',
        partial: true,
        message: '2 of 3 downloaded',
      });
      expect(registry.isSteamCmdBusy()).toBe(false);
      const last = broadcast.mock.calls.at(-1)?.[1] as { task: { partial?: boolean } };
      expect(last.task.partial).toBe(true);
    });

    it('leaves partial unset when the run returns a plain string', async () => {
      const broadcast = vi.fn();
      const registry = new BackgroundTaskRegistry({ broadcast });

      const task = registry.startSteamCmdTask({
        kind: 'mod_download',
        serverId: 'srv-1',
        label: 'Download',
        run: async () => 'All done',
      });
      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('succeeded'));

      const dto = registry.get(task.id);
      expect(dto?.message).toBe('All done');
      expect(dto?.partial).toBeUndefined();
      const last = broadcast.mock.calls.at(-1)?.[1] as { task: { partial?: boolean } };
      expect(last.task.partial).toBeUndefined();
    });

    it('does not mark a cancelled run partial even if it returned a partial outcome', async () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      let finish!: () => void;
      const task = registry.startSteamCmdTask({
        kind: 'mod_batch_download',
        serverId: 'srv-1',
        label: 'Download',
        run: async () => {
          await new Promise<void>(resolve => {
            finish = resolve;
          });
          return { message: 'half', partial: true as const };
        },
      });

      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      registry.cancel(task.id);
      finish();
      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('cancelled'));

      expect(registry.get(task.id)?.partial).toBeUndefined();
    });
  });

  describe('trailing progress broadcast (AC-28)', () => {
    type Ctx = Parameters<Parameters<BackgroundTaskRegistry['startSteamCmdTask']>[0]['run']>[0];

    /** Starts a task that stays running until `finish`, with fake timers already on. */
    async function startHeld(totalItems?: number) {
      const broadcast = vi.fn();
      const registry = new BackgroundTaskRegistry({ broadcast });
      let ctx!: Ctx;
      let finish!: () => void;
      const task = registry.startSteamCmdTask({
        kind: 'mod_batch_download',
        serverId: 'srv-1',
        label: 'Download',
        totalItems,
        run: c => {
          ctx = c;
          return new Promise<void>(resolve => {
            finish = resolve;
          });
        },
      });
      await vi.advanceTimersByTimeAsync(0);
      const sent = () =>
        broadcast.mock.calls.map(
          call => (call[1] as { task: { progress: { currentItem?: string | null } } }).task,
        );
      return { registry, broadcast, ctx, finish, task, sent };
    }

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('sends a throttled update after the window with the latest state only', async () => {
      const { ctx, broadcast, sent } = await startHeld();
      expect(broadcast).toHaveBeenCalledTimes(1);

      ctx.updateProgress({ currentItem: 'first' }, 'one');
      ctx.updateProgress({ currentItem: 'second' }, 'two');
      expect(broadcast).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(149);
      expect(broadcast).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(broadcast).toHaveBeenCalledTimes(2);
      expect(sent()[1].progress.currentItem).toBe('second');
      await vi.advanceTimersByTimeAsync(1000);
      expect(broadcast).toHaveBeenCalledTimes(2);
    });

    it('waits only for the rest of the window when the last broadcast was recent', async () => {
      const { ctx, broadcast } = await startHeld();
      await vi.advanceTimersByTimeAsync(100);

      ctx.updateProgress({ currentItem: 'a' });
      await vi.advanceTimersByTimeAsync(49);
      expect(broadcast).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(broadcast).toHaveBeenCalledTimes(2);
    });

    it('sends at once outside the window and cancels the pending trailing send', async () => {
      const { ctx, broadcast } = await startHeld();
      ctx.updateProgress({ currentItem: 'a' });
      vi.setSystemTime(Date.now() + 200);
      ctx.updateProgress({ currentItem: 'b' });
      expect(broadcast).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(1000);
      expect(broadcast).toHaveBeenCalledTimes(2);
    });

    it('keeps a single pending timer for many skipped updates', async () => {
      const { ctx } = await startHeld();
      for (let i = 0; i < 20; i += 1) ctx.updateProgress({ currentItem: `m${i}` });
      expect(vi.getTimerCount()).toBe(1);
    });

    it('does not keep the process alive with the trailing timer', async () => {
      const { ctx } = await startHeld();
      const original = globalThis.setTimeout;
      const unrefCalls: number[] = [];
      const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
        ...args: Parameters<typeof setTimeout>
      ) => {
        const timer = original(...args) as unknown as { unref: () => unknown };
        const realUnref = timer.unref.bind(timer);
        timer.unref = () => {
          unrefCalls.push(1);
          return realUnref();
        };
        return timer;
      }) as typeof setTimeout);
      try {
        ctx.updateProgress({ currentItem: 'a' });
      } finally {
        spy.mockRestore();
      }
      expect(unrefCalls).toHaveLength(1);
    });

    it('drops the pending send when the task finishes, and sends only the final state', async () => {
      const { ctx, finish, broadcast, registry, task, sent } = await startHeld(2);
      ctx.updateProgress({ currentItem: 'a' });
      finish();
      await vi.advanceTimersByTimeAsync(0);
      const afterFinish = broadcast.mock.calls.length;

      expect(registry.get(task.id)?.state).toBe('succeeded');
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(1000);
      expect(broadcast).toHaveBeenCalledTimes(afterFinish);
      expect(sent().at(-1)).toMatchObject({ state: 'succeeded' });
    });

    it('drops the pending send when the registry is closed', async () => {
      const { ctx, registry, broadcast } = await startHeld();
      ctx.updateProgress({ currentItem: 'a' });
      registry.close();
      await vi.advanceTimersByTimeAsync(1000);
      expect(broadcast).toHaveBeenCalledTimes(1);
    });

    it('reports 100 only when the task succeeds', async () => {
      const { ctx, finish, registry, task } = await startHeld(1);
      ctx.updateProgress({ percent: 99 });
      expect(registry.get(task.id)?.progress.percent).toBe(99);
      finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(registry.get(task.id)?.progress).toMatchObject({ percent: 100, completedItems: 1 });
    });

    it('does not report 100 when the task fails', async () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const task = registry.startSteamCmdTask({
        kind: 'mod_batch_download',
        serverId: 'srv-1',
        label: 'Download',
        run: async ctx => {
          ctx.updateProgress({ percent: 40 });
          throw new Error('boom');
        },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(registry.get(task.id)).toMatchObject({ state: 'failed', progress: { percent: 40 } });
    });

    it('keeps the broadcast payload bounded for a 200-mod batch', async () => {
      const { ctx, broadcast } = await startHeld(200);
      const items = Array.from({ length: 200 }, (_, i) => ({
        modId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        workshopId: `${i}`,
        name: `Mod ${i}`,
        stage: 'queued' as const,
      }));
      ctx.updateProgress({ items });
      await vi.advanceTimersByTimeAsync(150);

      const payload = JSON.stringify(broadcast.mock.calls.at(-1)?.[1]);
      expect(payload.length).toBeLessThan(64 * 1024);
    });
  });

  describe('initial items', () => {
    const item = {
      modId: '00000000-0000-4000-8000-000000000011',
      workshopId: '100',
      name: 'CF',
      stage: 'queued' as const,
    };

    it('seeds progress.items in the DTO and in the first broadcast', async () => {
      const broadcast = vi.fn();
      const registry = new BackgroundTaskRegistry({ broadcast });

      const task = registry.startSteamCmdTask({
        kind: 'mod_batch_download',
        serverId: 'srv-1',
        label: 'Download',
        totalItems: 1,
        initialItems: [item],
        run: async () => 'ok',
      });
      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('succeeded'));

      expect(task.progress.items).toEqual([item]);
      expect(registry.get(registry.list()[0].id)?.progress.items).toEqual([item]);
      const first = broadcast.mock.calls[0]?.[1] as { task: { progress: { items?: unknown[] } } };
      expect(first.task.progress.items).toEqual([item]);
    });

    it('leaves progress.items unset when no initial items are given', () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      const task = registry.startSteamCmdTask({
        kind: 'server_update',
        serverId: null,
        label: 'Update',
        run: async () => 'ok',
      });
      expect('items' in task.progress).toBe(false);
    });

    it('replaces the items when a progress update carries new ones', async () => {
      const registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
      let release!: () => void;
      const task = registry.startSteamCmdTask({
        kind: 'mod_batch_download',
        serverId: 'srv-1',
        label: 'Download',
        initialItems: [item],
        run: async ctx => {
          ctx.updateProgress({ items: [{ ...item, stage: 'downloading' }] });
          await new Promise<void>(resolve => {
            release = resolve;
          });
          return 'ok';
        },
      });

      await vi.waitFor(() =>
        expect(registry.get(task.id)?.progress.items?.[0].stage).toBe('downloading'),
      );
      release();
      await vi.waitFor(() => expect(registry.get(task.id)?.state).toBe('succeeded'));
    });
  });
});

describe('file locks and failed task params', () => {
  const settled = () => new Promise(resolve => setTimeout(resolve, 10));
  const registry = () => new BackgroundTaskRegistry({ broadcast: vi.fn() });

  it.each([
    ['server_backup', 'SERVER_BACKUP_IN_PROGRESS'],
    ['server_restore', 'SERVER_RESTORE_IN_PROGRESS'],
    ['server_wipe', 'SERVER_WIPE_IN_PROGRESS'],
  ] as const)('refuses other work on the files while a %s runs', async (kind, errorCode) => {
    const tasks = registry();
    let release: () => void = () => undefined;
    tasks.startBackupTask({
      kind,
      serverId: 'a',
      serverName: 'Alpha',
      lockedServerIds: ['a', 'b'],
      label: 'x',
      run: () => new Promise<void>(resolve => (release = resolve)),
    });
    const refusal = expect.objectContaining({ errorCode, params: { name: 'Alpha' } });
    const run = async () => undefined;

    expect(tasks.lockingKind('b')).toBe(kind);
    expect(() =>
      tasks.startBackupTask({
        kind: 'server_wipe',
        serverId: 'b',
        lockedServerIds: ['b'],
        label: 'y',
        run,
      }),
    ).toThrow(refusal);
    expect(() =>
      tasks.startSteamCmdTask({ kind: 'server_update', serverId: 'b', label: 'y', run }),
    ).toThrow(refusal);
    await Promise.resolve();
    release();
    await settled();
    expect(tasks.lockingKind('b')).toBeNull();
  });

  it.each([
    ['copies the params of a failed task', { path: 'a/b' }, { path: 'a/b' }],
    ['drops params that are not valid', { path: { content: 'secret' } }, undefined],
  ])('%s', async (_name, params, expected) => {
    const tasks = registry();
    const task = tasks.startBackupTask({
      kind: 'server_restore',
      serverId: 'a',
      lockedServerIds: ['a'],
      label: 'x',
      run: async () => {
        throw Object.assign(new Error('no'), { errorCode: 'SERVER_SWAP_FAILED', params });
      },
    });
    await settled();

    expect(tasks.get(task.id)?.errorParams).toEqual(expected);
  });
});
