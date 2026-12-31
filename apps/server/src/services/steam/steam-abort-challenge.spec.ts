import { eq } from 'drizzle-orm';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { setTimeout as realSleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  encryptVaultSecret,
  initDatabase,
  resolveVaultKey,
  type SteamSettings,
  steamSettings,
  verifyVaultKey,
} from '@aegis/database';

import type { SseHub } from '../realtime/sse-hub';

import type { SteamPathService } from './steam-path.service';
import { SteamRunnerService } from './steam-runner.service';
import { SteamSettingsService } from './steam-settings.service';

// The vault key lives on disk or in the environment; the real encrypt and decrypt stay.
vi.mock('@aegis/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/database')>()),
  resolveVaultKey: vi.fn(),
  verifyVaultKey: vi.fn(),
}));

const mockSpawn = vi.fn();
// Windows starts SteamCMD in a console; the same fake process stands in for it.
vi.mock('./steamcmd-console', async () => ({
  spawnInConsole: (await import('node:child_process')).spawn,
}));
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: (...args: unknown[]) => mockSpawn(...args),
}));

const VAULT_KEY = Buffer.alloc(32, 7);
const HOST_PLATFORM = process.platform;
const PROMPT = 'Enter your Steam Guard code: ';

interface MockProc extends EventEmitter {
  stdin: PassThrough & { writable?: boolean };
  stdout: EventEmitter;
  stderr: EventEmitter;
  killed: boolean;
  kill: ReturnType<typeof vi.fn>;
  pid?: number;
}

function createProc(): MockProc {
  const proc = new EventEmitter() as MockProc;
  proc.stdin = Object.assign(new PassThrough(), { writable: true });
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.killed = false;
  // A started process has a pid; 0 keeps killSteamCmd on child.kill, never a real process group.
  proc.pid = 0;
  proc.kill = vi.fn(() => {
    proc.killed = true;
    return true;
  });
  return proc;
}

const spawned = async () => {
  for (let i = 0; i < 1000 && !mockSpawn.mock.calls.length; i++) await realSleep(1);
  expect(mockSpawn).toHaveBeenCalled();
};

describe('aborting a pending Steam Guard challenge', () => {
  let db: DatabaseInstance;
  let hub: SseHub;
  let proc: MockProc;
  let runner: SteamRunnerService;
  let service: SteamSettingsService;

  const broadcasts = () => vi.mocked(hub.broadcast).mock.calls;
  const eventsOf = (name: string) => broadcasts().filter(call => call[0] === name);
  const statusEvents = () => eventsOf('steam.auth.status').map(call => call[1]);

  const row = (): SteamSettings => ({
    id: 'default',
    steamCmdPath: path.join(os.tmpdir(), 'steamcmd', 'steamcmd.exe'),
    steamWorkshopPath: os.tmpdir(),
    steamMetaPath: os.tmpdir(),
    authMode: 'account',
    steamUsername: 'test_operator',
    steamPasswordEncrypted: encryptVaultSecret('pw', VAULT_KEY),
    gameServerAppId: 223350,
    workshopAppId: 221100,
    branch: 'public',
    branchPasswordEncrypted: null,
    steamWebApiKeyEncrypted: null,
    sessionStatus: 'UNAUTHENTICATED',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  /** Starts a sign-in with a status spy and returns the pending challenge id. */
  const startChallenge = async () => {
    const onStatusChange = vi.fn();
    const done = runner.spawnAuthenticatedLogin(row(), VAULT_KEY, onStatusChange);
    await spawned();
    proc.stdout.emit('data', Buffer.from(PROMPT));
    const challengeId = (eventsOf('steam.auth.challenge')[0]![1] as { challengeId: string })
      .challengeId;
    return { onStatusChange, done, challengeId };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // better-sqlite3 picks its native binary from process.platform on first load, so open the DB first.
    db = initDatabase({ dbPath: ':memory:' });
    Object.defineProperty(process, 'platform', { value: 'win32' });
    hub = { broadcast: vi.fn(), subscribe: vi.fn(), sendTo: vi.fn(), destroy: vi.fn() } as never;
    proc = createProc();
    mockSpawn.mockReturnValue(proc);
    const paths = {
      validateSteamCmdPath: vi.fn().mockResolvedValue({ valid: true }),
      validateStoragePath: vi.fn().mockResolvedValue({ valid: true, freeBytes: 1e12 }),
      getAvailableDiskSpace: vi.fn().mockResolvedValue(1e12),
      validateLexicalPath: vi.fn().mockReturnValue({ valid: true }),
      getVolumeCapacity: vi.fn().mockResolvedValue(null),
    };
    runner = new SteamRunnerService(hub, paths as unknown as SteamPathService);
    service = new SteamSettingsService({
      db: db.db,
      hub,
      pathService: paths as unknown as SteamPathService,
      runner,
    });
    vi.mocked(resolveVaultKey).mockReturnValue(VAULT_KEY);
    vi.mocked(verifyVaultKey).mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(process, 'platform', { value: HOST_PLATFORM });
    db.close();
  });

  describe('runner', () => {
    it('reports UNAUTHENTICATED once, ahead of challenge.expired', async () => {
      const { onStatusChange, done, challengeId } = await startChallenge();
      const before = broadcasts().length;

      runner.abortChallenge(challengeId);
      proc.emit('close', 0);
      await done;

      expect(onStatusChange.mock.calls).toEqual([['CHALLENGE_REQUIRED'], ['UNAUTHENTICATED']]);
      const after = broadcasts().slice(before);
      expect(after).toEqual([
        ['steam.auth.status', { status: 'UNAUTHENTICATED' }],
        ['steam.auth.challenge.expired', { challengeId }],
      ]);
    });

    it('changes no status and broadcasts nothing for an unknown challenge id', async () => {
      const { onStatusChange, done } = await startChallenge();
      const before = broadcasts().length;

      expect(() => runner.abortChallenge('unknown-challenge-uuid')).toThrow();

      expect(onStatusChange.mock.calls).toEqual([['CHALLENGE_REQUIRED']]);
      expect(broadcasts()).toHaveLength(before);
      proc.emit('close', 0);
      await done;
    });

    it('changes no status and broadcasts nothing when the challenge already ended', async () => {
      const { onStatusChange, done, challengeId } = await startChallenge();
      runner.abortChallenge(challengeId);
      const statusCalls = onStatusChange.mock.calls.length;
      const before = broadcasts().length;

      expect(() => runner.abortChallenge(challengeId)).toThrow();

      expect(onStatusChange.mock.calls).toHaveLength(statusCalls);
      expect(broadcasts()).toHaveLength(before);
      proc.emit('close', 0);
      await done;
    });

    it('does not store EXPIRED when the old timeout elapses after the abort', async () => {
      vi.useFakeTimers();
      const { onStatusChange, done, challengeId } = await startChallenge();
      runner.abortChallenge(challengeId);

      await vi.advanceTimersByTimeAsync(300_000);

      expect(onStatusChange.mock.calls).toEqual([['CHALLENGE_REQUIRED'], ['UNAUTHENTICATED']]);
      expect(statusEvents()).not.toContainEqual({ status: 'EXPIRED' });
      proc.emit('close', 0);
      await done;
    });

    it('does not store a failure when the aborted process closes with an error code', async () => {
      const { onStatusChange, done, challengeId } = await startChallenge();
      runner.abortChallenge(challengeId);

      proc.emit('close', 1);
      await done;

      expect(onStatusChange.mock.calls).toEqual([['CHALLENGE_REQUIRED'], ['UNAUTHENTICATED']]);
      expect(eventsOf('steam.auth.failed')).toHaveLength(0);
    });
  });

  describe('settings service', () => {
    const storedStatus = () =>
      db.db.select().from(steamSettings).where(eq(steamSettings.id, 'default')).get()!
        .sessionStatus;

    const seedAndStartLogin = async () => {
      await service.get(); // creates the default row
      const values: Partial<typeof steamSettings.$inferInsert> = row();
      delete values.id;
      db.db.update(steamSettings).set(values).where(eq(steamSettings.id, 'default')).run();
      await service.startLogin();
      await spawned();
      proc.stdout.emit('data', Buffer.from(PROMPT));
      return (eventsOf('steam.auth.challenge')[0]![1] as { challengeId: string }).challengeId;
    };

    it('stores CHALLENGE_REQUIRED while the challenge is pending', async () => {
      await seedAndStartLogin();

      expect(storedStatus()).toBe('CHALLENGE_REQUIRED');
      proc.emit('close', 0);
    });

    it('stores and returns UNAUTHENTICATED, not CHALLENGE_REQUIRED, after the abort', async () => {
      const challengeId = await seedAndStartLogin();

      await service.abortChallenge(challengeId);

      expect(storedStatus()).toBe('UNAUTHENTICATED');
      expect((await service.get()).sessionStatus).toBe('UNAUTHENTICATED');
      proc.emit('close', 0);
    });

    it('keeps UNAUTHENTICATED after the aborted process closes', async () => {
      const challengeId = await seedAndStartLogin();
      await service.abortChallenge(challengeId);

      proc.emit('close', 1);
      await realSleep(5);

      expect((await service.get()).sessionStatus).toBe('UNAUTHENTICATED');
    });
  });
});
