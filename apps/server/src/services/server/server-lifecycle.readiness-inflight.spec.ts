import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { createInitSequenceCheck } from '../logs/server-readiness';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { FakeRconSessions } from './__fixtures__/fake-rcon-session';
import { ServerLifecycleService } from './server-lifecycle.service';

// The log read is held open here; real files are covered by server-lifecycle.readiness.spec.ts.
vi.mock('../logs/server-readiness', () => ({ createInitSequenceCheck: vi.fn() }));

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const WINDOW = 10;

describe('ServerLifecycleService while a log check is in flight', () => {
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let service: ServerLifecycleService;
  let warn: ReturnType<typeof vi.fn>;
  let finishRead: (ready: boolean) => void;
  const read = vi.fn(
    () =>
      new Promise<boolean>(resolve => {
        finishRead = resolve;
      }),
  );

  const row = () => dbInstance.db.select().from(servers).all()[0];

  beforeEach(async () => {
    vi.useFakeTimers();
    read.mockClear();
    vi.mocked(createInitSequenceCheck).mockReset().mockReturnValue(read);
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
        createdAt: now,
        updatedAt: now,
      })
      .run();
    processes = new FakeProcessManager();
    warn = vi.fn();
    service = new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: () => undefined },
        rcon: new FakeRconSessions().factory,
      },
      {
        readyPollMs: WINDOW,
        readinessProbe: async () => true,
        platform: 'linux',
        logger: { info: vi.fn(), warn, error: vi.fn() },
      },
    );
    await service.start(SERVER_ID);
    await vi.advanceTimersByTimeAsync(WINDOW);
    expect(read).toHaveBeenCalledTimes(1);
  });

  afterEach(async () => {
    await service.close();
    dbInstance.close();
    vi.useRealTimers();
  });

  it('keeps an exit during the read as a failed start', async () => {
    processes.exit(1000);
    await vi.advanceTimersByTimeAsync(0);

    finishRead(true);
    await vi.advanceTimersByTimeAsync(WINDOW);

    expect(row()).toMatchObject({ status: 'failed', lastExitReason: 'start_failed' });
  });

  it('keeps a force-stop during the read stopped', async () => {
    await service.forceStop(SERVER_ID);

    finishRead(true);
    await vi.advanceTimersByTimeAsync(WINDOW);

    expect(row()).toMatchObject({ status: 'stopped', lastExitReason: 'force_stopped' });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reuses one check across reads, so the log is followed rather than reopened', async () => {
    finishRead(false);
    await vi.advanceTimersByTimeAsync(WINDOW);
    expect(row()?.status).toBe('starting');

    finishRead(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(row()?.status).toBe('running');
    expect(createInitSequenceCheck).toHaveBeenCalledTimes(1);
  });

  it('logs a warning when the log cannot be read', () => {
    const onError = vi.mocked(createInitSequenceCheck).mock.calls[0]?.[1];

    onError?.(new Error('EACCES'));
    onError?.('gone');

    expect(warn).toHaveBeenCalledWith(
      { serverId: SERVER_ID, error: 'EACCES' },
      'Server log could not be read; the server stays starting',
    );
    expect(warn).toHaveBeenCalledWith(
      { serverId: SERVER_ID, error: 'gone' },
      'Server log could not be read; the server stays starting',
    );
  });
});
