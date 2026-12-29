import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_LAUNCH_OPTIONS } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';
import type { ManagedProcess, SpawnSpec } from '@aegis/platform';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const POLL = 500;

/** A spawn that waits for `release`, and a handle without `exited`, as a launcher gives. */
class SlowOrphanManager extends FakeProcessManager {
  release: () => void = () => undefined;
  fail: (error: Error) => void = () => undefined;

  override async spawn(spec: SpawnSpec): Promise<ManagedProcess> {
    await new Promise<void>((resolve, reject) => {
      this.release = resolve;
      this.fail = reject;
    });
    const { identity, startedAt } = await super.spawn(spec);
    return { identity, startedAt };
  }
}

let dbInstance: DatabaseInstance;
let processes: SlowOrphanManager;
let service: ServerLifecycleService;

const row = () => dbInstance.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get();

beforeEach(() => {
  vi.useFakeTimers();
  dbInstance = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  dbInstance.db
    .insert(servers)
    .values({
      id: SERVER_ID,
      name: 'Chernarus',
      installPath: '/opt/dayz',
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      gamePort: 2302,
      launchOptions: DEFAULT_LAUNCH_OPTIONS,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  processes = new SlowOrphanManager();
  service = new ServerLifecycleService(
    {
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      processes,
      locks: { assertNoActiveEditLock: vi.fn() },
    },
    { readinessProbe: async () => false, pollIntervalMs: POLL, platform: 'linux' },
  );
});

afterEach(async () => {
  await service.close();
  dbInstance.close();
  vi.useRealTimers();
});

describe('closing during a start (DSM-00273 AC-7)', () => {
  it('waits until the pid of the starting server is stored', async () => {
    const start = service.start(SERVER_ID);
    const closed = vi.fn();
    const close = service.close().then(closed);
    await vi.advanceTimersByTimeAsync(0);
    expect(closed).not.toHaveBeenCalled();

    processes.release();
    await close;
    await start;

    expect(row()).toMatchObject({ status: 'starting', processPid: 1000 });
    expect(service.watchedCount).toBe(0);
    expect(processes.killCalls).toEqual([]);
  });

  it('also finishes when that start fails', async () => {
    const start = service.start(SERVER_ID).catch((error: unknown) => error);
    const close = service.close();

    processes.fail(new Error('no such file'));
    await close;

    await expect(start).resolves.toMatchObject({ errorCode: 'SERVER_START_FAILED' });
    expect(row()?.status).toBe('failed');
  });

  it('refuses a new start and spawns nothing', async () => {
    await service.close();

    await expect(service.start(SERVER_ID)).rejects.toMatchObject({
      errorCode: 'SERVER_START_FAILED',
      message: 'Aegis is shutting down.',
    });
    expect(row()?.status).toBe('stopped');
    expect(processes.spawnCalls).toEqual([]);
  });
});

describe('a server without an exit promise (DSM-00273 AC-7)', () => {
  it('is noticed as exited by the pid poll', async () => {
    const start = service.start(SERVER_ID);
    processes.release();
    await start;

    processes.exit(1000);
    await vi.advanceTimersByTimeAsync(POLL);

    expect(row()).toMatchObject({ status: 'failed', processPid: null });
  });
});
