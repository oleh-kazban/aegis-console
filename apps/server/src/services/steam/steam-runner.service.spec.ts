import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { setTimeout as realSleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { encryptVaultSecret, type SteamSettings } from '@aegis/database';

import type { SseHub } from '../realtime/sse-hub';

import { SteamPathService } from './steam-path.service';
import { SteamRunnerService } from './steam-runner.service';
import { getSteamSessionDirs, hasSteamSession } from './steam-session-dir';
import { steamCmdWorkingDir } from './steamcmd-paths';

interface MockChildProcess extends EventEmitter {
  stdin: PassThrough & { destroyed?: boolean; writable?: boolean };
  stdout: EventEmitter;
  stderr: EventEmitter;
  killed: boolean;
  kill: (signal?: string) => boolean;
  pid?: number;
}

function createMockChildProcess(): MockChildProcess {
  const proc = new EventEmitter() as MockChildProcess;
  const stdin = new PassThrough() as PassThrough & { destroyed?: boolean; writable?: boolean };
  stdin.writable = true;
  proc.stdin = stdin;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.killed = false;
  // A started process has a pid; 0 keeps killSteamCmd on child.kill, never a real process group.
  proc.pid = 0;
  proc.kill = vi.fn().mockImplementation(() => {
    proc.killed = true;
    return true;
  });
  return proc;
}

const mockSpawn = vi.fn();

// SteamCMD starts after the async path checks, so a test waits for the spawn before it drives the child.
// It polls on the real clock (node:timers/promises is not faked), so it never moves a fake clock.
const spawned = async () => {
  for (let i = 0; i < 1000 && !mockSpawn.mock.calls.length; i++) await realSleep(1);
  expect(mockSpawn).toHaveBeenCalled();
};

// Windows starts SteamCMD in a console; the same fake process stands in for it.
vi.mock('./steamcmd-console', async () => ({
  spawnInConsole: (await import('node:child_process')).spawn,
}));
// Real behaviour by default; a test makes one helper reject to cover a failure after the lock is taken.
vi.mock('./steam-session-dir', async importOriginal => {
  const actual = await importOriginal<typeof import('./steam-session-dir')>();
  return {
    ...actual,
    getSteamSessionDirs: vi.fn(actual.getSteamSessionDirs),
    hasSteamSession: vi.fn(actual.hasSteamSession),
  };
});
vi.mock('./steamcmd-paths', async importOriginal => {
  const actual = await importOriginal<typeof import('./steamcmd-paths')>();
  return { ...actual, steamCmdWorkingDir: vi.fn(actual.steamCmdWorkingDir) };
});
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    spawn: (...args: unknown[]) => mockSpawn(...args),
  };
});

const HOST_PLATFORM = process.platform;

describe('SteamRunnerService (apps/server/src/services/steam)', () => {
  let mockHub: SseHub;
  let runner: SteamRunnerService;
  let mockProc: MockChildProcess;

  beforeEach(() => {
    vi.clearAllMocks();
    mockHub = {
      subscribe: vi.fn(),
      broadcast: vi.fn(),
      sendTo: vi.fn(),
      destroy: vi.fn(),
    } as unknown as SseHub;

    mockProc = createMockChildProcess();
    mockSpawn.mockReturnValue(mockProc);

    const mockPathService = {
      // Promise results: the runner must await the async path service (R-CATCH-2).
      validateSteamCmdPath: vi.fn().mockResolvedValue({ valid: true }),
      validateStoragePath: vi
        .fn()
        .mockResolvedValue({ valid: true, freeBytes: 100 * 1024 * 1024 * 1024 }),
      getAvailableDiskSpace: vi.fn().mockResolvedValue(100 * 1024 * 1024 * 1024),
      validateLexicalPath: vi.fn().mockReturnValue({ valid: true }),
    } as unknown as SteamPathService;

    runner = new SteamRunnerService(mockHub, mockPathService);
  });

  // The binary-folder session rule is the Windows one; Linux cases pin 'linux' in their own blocks.
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: HOST_PLATFORM });
  });

  describe('runSession secrets (SR-2 follow-up)', () => {
    const SECRET = 'beta-password-99';
    let binaryDir: string;

    beforeEach(() => {
      binaryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-session-'));
      fs.writeFileSync(path.join(binaryDir, 'steamcmd.exe'), '');
    });

    afterEach(() => {
      fs.rmSync(binaryDir, { recursive: true, force: true });
    });

    const anonymousSettings = (): SteamSettings => ({
      id: 'default',
      steamCmdPath: path.join(binaryDir, 'steamcmd.exe'),
      steamWorkshopPath: os.tmpdir(),
      steamMetaPath: os.tmpdir(),
      authMode: 'anonymous',
      steamUsername: null,
      steamPasswordEncrypted: null,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      branchPasswordEncrypted: null,
      sessionStatus: 'UNAUTHENTICATED',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const runWith = async (secrets?: string[]) => {
      const lines: string[] = [];
      const run = runner.runSession({
        settings: anonymousSettings(),
        commands: ['+app_update', '223350', '-betapassword', SECRET],
        secrets,
        onLine: line => lines.push(line),
      });
      await spawned();
      mockProc.stdout.emit('data', Buffer.from(`using ${SECRET} now\n`));
      mockProc.emit('close', 0);
      await run;
      return lines;
    };

    it('redacts the passed secrets from the reported lines', async () => {
      const lines = await runWith([SECRET]);

      expect(lines.length).toBeGreaterThan(0);
      expect(lines.join('\n')).not.toContain(SECRET);
    });

    it('leaves the output as it is when no secrets are passed', async () => {
      const lines = await runWith();

      expect(lines.join('\n')).toContain(`using ${SECRET} now`);
    });
  });

  describe('install hold and lock release after a rejected helper (AC-6, AC-7)', () => {
    const vaultKey = Buffer.alloc(32, 7);
    let binaryDir: string;

    beforeEach(() => {
      binaryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-hold-'));
      fs.writeFileSync(path.join(binaryDir, 'steamcmd.exe'), '');
    });

    afterEach(() => {
      fs.rmSync(binaryDir, { recursive: true, force: true });
    });

    const settings = (overrides: Partial<SteamSettings> = {}): SteamSettings => ({
      id: 'default',
      steamCmdPath: path.join(binaryDir, 'steamcmd.exe'),
      steamWorkshopPath: os.tmpdir(),
      steamMetaPath: os.tmpdir(),
      authMode: 'anonymous',
      steamUsername: null,
      steamPasswordEncrypted: null,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      branchPasswordEncrypted: null,
      sessionStatus: 'UNAUTHENTICATED',
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    });
    const account = () =>
      settings({
        authMode: 'account',
        steamUsername: 'dayz_operator',
        steamPasswordEncrypted: encryptVaultSecret('pw-12345', vaultKey),
      });

    const finishRun = async (run: Promise<unknown>) => {
      await spawned();
      mockProc.emit('close', 0);
      await run;
    };

    describe('beginInstall / endInstall', () => {
      it('marks the runner busy until the install ends', () => {
        runner.beginInstall();
        expect(runner.isBusy()).toBe(true);

        runner.endInstall();
        expect(runner.isBusy()).toBe(false);
      });

      it('refuses a second beginInstall while an install is in flight', () => {
        runner.beginInstall();

        expect(() => runner.beginInstall()).toThrow(
          expect.objectContaining({ errorCode: 'TASK_CONCURRENCY_CONFLICT' }),
        );
      });

      it.each([
        ['runSession', () => runner.runSession({ settings: settings(), commands: ['+quit'] })],
        ['runDiagnostics', () => runner.runDiagnostics(settings())],
        ['spawnAuthenticatedLogin', () => runner.spawnAuthenticatedLogin(account(), vaultKey)],
      ])('refuses %s with TASK_CONCURRENCY_CONFLICT while installing', async (_name, start) => {
        runner.beginInstall();

        await expect(start()).rejects.toMatchObject({ errorCode: 'TASK_CONCURRENCY_CONFLICT' });

        expect(mockSpawn).not.toHaveBeenCalled();
        expect(runner.isBusy()).toBe(true);
      });

      it('lets a session run again after the install ended', async () => {
        runner.beginInstall();
        runner.endInstall();

        await finishRun(
          (async () => {
            const run = runner.runSession({ settings: settings(), commands: ['+quit'] });
            await spawned();
            mockProc.emit('close', 0);
            return await run;
          })(),
        );

        expect(runner.isBusy()).toBe(false);
      });
    });

    describe('a helper that rejects after the operation lock was taken', () => {
      const boom = new Error('helper boom');

      it.each([
        ['session dirs', () => vi.mocked(getSteamSessionDirs).mockRejectedValueOnce(boom)],
        ['saved-session lookup', () => vi.mocked(hasSteamSession).mockRejectedValueOnce(boom)],
        ['working dir', () => vi.mocked(steamCmdWorkingDir).mockRejectedValueOnce(boom)],
      ])('frees the runner and surfaces the error from runSession (%s)', async (_name, arm) => {
        arm();

        await expect(
          runner.runSession({ settings: account(), vaultKey, commands: ['+quit'] }),
        ).rejects.toThrow('helper boom');

        expect(runner.isBusy()).toBe(false);
        expect(mockSpawn).not.toHaveBeenCalled();
      });

      it('runs a following session after a rejected one', async () => {
        vi.mocked(steamCmdWorkingDir).mockRejectedValueOnce(boom);
        await expect(
          runner.runSession({ settings: settings(), commands: ['+quit'] }),
        ).rejects.toThrow('helper boom');

        const run = runner.runSession({ settings: settings(), commands: ['+quit'] });
        await finishRun(run);

        expect(runner.isBusy()).toBe(false);
      });

      it.each([
        ['session dirs', () => vi.mocked(getSteamSessionDirs).mockRejectedValueOnce(boom)],
        ['saved-session lookup', () => vi.mocked(hasSteamSession).mockRejectedValueOnce(boom)],
        ['working dir', () => vi.mocked(steamCmdWorkingDir).mockRejectedValueOnce(boom)],
      ])(
        'frees the runner and surfaces the error from the authenticated login (%s)',
        async (_name, arm) => {
          arm();

          await expect(runner.spawnAuthenticatedLogin(account(), vaultKey)).rejects.toThrow(
            'helper boom',
          );

          expect(runner.isBusy()).toBe(false);
          expect(mockSpawn).not.toHaveBeenCalled();
        },
      );

      it('starts a following authenticated login after a rejected one', async () => {
        vi.mocked(steamCmdWorkingDir).mockRejectedValueOnce(boom);
        await expect(runner.spawnAuthenticatedLogin(account(), vaultKey)).rejects.toThrow(
          'helper boom',
        );

        const login = runner.spawnAuthenticatedLogin(account(), vaultKey);
        await finishRun(login);

        expect(mockSpawn).toHaveBeenCalledTimes(1);
      });

      it('frees the runner when the session dirs lookup rejects during diagnostics', async () => {
        vi.mocked(getSteamSessionDirs).mockRejectedValueOnce(boom);

        await expect(runner.runDiagnostics(settings())).rejects.toThrow('helper boom');

        expect(runner.isBusy()).toBe(false);
      });

      it('frees the runner when the working dir lookup rejects during diagnostics', async () => {
        vi.mocked(steamCmdWorkingDir).mockRejectedValueOnce(boom);

        await runner.runDiagnostics(settings()).catch(() => undefined);

        expect(runner.isBusy()).toBe(false);
      });
    });
  });

  describe('Session Token Purge (REQ-04)', () => {
    let tempMetaDir: string;

    beforeEach(() => {
      tempMetaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-meta-'));
      fs.writeFileSync(path.join(tempMetaDir, 'steamcmd.exe'), '');
    });

    afterEach(() => {
      if (fs.existsSync(tempMetaDir)) {
        fs.rmSync(tempMetaDir, { recursive: true, force: true });
      }
    });

    it('clears ssfn files and config.vdf while leaving other files intact', async () => {
      const ssfn1 = path.join(tempMetaDir, 'ssfn123456789012345');
      const ssfn2 = path.join(tempMetaDir, 'ssfn987654321098765');
      const preserveFile = path.join(tempMetaDir, 'appmanifest_223350.acf');

      const configDir = path.join(tempMetaDir, 'config');
      fs.mkdirSync(configDir, { recursive: true });
      const vdfFile = path.join(configDir, 'config.vdf');
      const vdfBak = path.join(configDir, 'config.vdf.bak');

      fs.writeFileSync(ssfn1, 'token-data-1');
      fs.writeFileSync(ssfn2, 'token-data-2');
      fs.writeFileSync(preserveFile, 'manifest-data');
      fs.writeFileSync(vdfFile, 'vdf-content');
      fs.writeFileSync(vdfBak, 'vdf-backup');

      const result = await runner.clearSessionTokens(path.join(tempMetaDir, 'steamcmd.exe'));

      expect(result.success).toBe(true);
      expect(result.clearedCount).toBe(4); // 2 ssfn + vdf + vdf.bak

      expect(fs.existsSync(ssfn1)).toBe(false);
      expect(fs.existsSync(ssfn2)).toBe(false);
      expect(fs.existsSync(vdfFile)).toBe(false);
      expect(fs.existsSync(vdfBak)).toBe(false);
      expect(fs.existsSync(preserveFile)).toBe(true);
    });

    it('returns 0 cleared count if the binary folder does not exist', async () => {
      const nonExistent = path.join(tempMetaDir, 'non_existent_subdir', 'steamcmd.exe');
      const result = await runner.clearSessionTokens(nonExistent);
      expect(result.success).toBe(true);
      expect(result.clearedCount).toBe(0);
    });

    it('clears the folder of the binary, not any other folder (AC-8)', async () => {
      const binaryDir = path.join(tempMetaDir, 'bin');
      const otherDir = path.join(tempMetaDir, 'meta');
      fs.mkdirSync(binaryDir);
      fs.mkdirSync(otherDir);
      fs.writeFileSync(path.join(binaryDir, 'steamcmd.exe'), '');
      fs.writeFileSync(path.join(binaryDir, 'ssfn1'), 'x');
      fs.writeFileSync(path.join(otherDir, 'ssfn2'), 'x');

      const result = await runner.clearSessionTokens(path.join(binaryDir, 'steamcmd.exe'));

      expect(result.clearedCount).toBe(1);
      expect(fs.existsSync(path.join(binaryDir, 'ssfn1'))).toBe(false);
      expect(fs.existsSync(path.join(otherDir, 'ssfn2'))).toBe(true);
    });

    it('removes nothing and leaves the parent folder alone when the path is a directory without the binary (SR-6)', async () => {
      const parent = path.join(tempMetaDir, 'steam-client');
      const sub = path.join(parent, 'steamcmd');
      fs.mkdirSync(path.join(parent, 'config'), { recursive: true });
      fs.mkdirSync(sub);
      fs.writeFileSync(path.join(parent, 'ssfn1'), 'x');
      fs.writeFileSync(path.join(parent, 'config', 'config.vdf'), 'x');

      const result = await runner.clearSessionTokens(sub);

      expect(result.clearedCount).toBe(0);
      expect(fs.existsSync(path.join(parent, 'ssfn1'))).toBe(true);
      expect(fs.existsSync(path.join(parent, 'config', 'config.vdf'))).toBe(true);
    });

    it('throws SESSION_CLEAR_FAILED when filesystem operation throws an error', async () => {
      // a directory named config.vdf cannot be unlinked
      fs.mkdirSync(path.join(tempMetaDir, 'config', 'config.vdf'), { recursive: true });

      const pending = runner.clearSessionTokens(path.join(tempMetaDir, 'steamcmd.exe'));

      await expect(pending).rejects.toMatchObject({
        message: expect.stringContaining('Failed to clear session tokens'),
        errorCode: 'SESSION_CLEAR_FAILED',
      });
    });

    it('rejects with SESSION_CLEAR_FAILED when the promise-based unlink fails', async () => {
      fs.writeFileSync(path.join(tempMetaDir, 'ssfn1'), 'x');
      vi.spyOn(fs.promises, 'unlink').mockRejectedValue(new Error('EBUSY: locked'));

      await expect(
        runner.clearSessionTokens(path.join(tempMetaDir, 'steamcmd.exe')),
      ).rejects.toMatchObject({
        message: expect.stringContaining('EBUSY: locked'),
        errorCode: 'SESSION_CLEAR_FAILED',
      });
    });

    it('returns a promise', async () => {
      const result = runner.clearSessionTokens(path.join(tempMetaDir, 'steamcmd.exe'));

      expect(result).toBeInstanceOf(Promise);
      await result;
    });
  });

  describe('resolveBinaryPath (R-CATCH-2)', () => {
    let dir: string;

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-resolve-'));
    });

    afterEach(() => {
      vi.restoreAllMocks();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it('returns a promise', async () => {
      const result = runner.resolveBinaryPath(dir);

      expect(result).toBeInstanceOf(Promise);
      await result;
    });

    it('returns the resolved path when it does not exist', async () => {
      const missing = path.join(dir, 'missing', 'steamcmd.exe');

      expect(await runner.resolveBinaryPath(missing)).toBe(path.resolve(missing));
    });

    it('returns a file path unchanged', async () => {
      const file = path.join(dir, 'steamcmd');
      fs.writeFileSync(file, '');

      expect(await runner.resolveBinaryPath(file)).toBe(file);
    });

    it('returns steamcmd.exe inside a directory', async () => {
      fs.writeFileSync(path.join(dir, 'steamcmd.exe'), '');
      fs.writeFileSync(path.join(dir, 'steamcmd.sh'), '');

      expect(await runner.resolveBinaryPath(dir)).toBe(path.join(dir, 'steamcmd.exe'));
    });

    it('returns steamcmd.sh inside a directory without steamcmd.exe', async () => {
      fs.writeFileSync(path.join(dir, 'steamcmd.sh'), '');

      expect(await runner.resolveBinaryPath(dir)).toBe(path.join(dir, 'steamcmd.sh'));
    });

    it('returns the directory itself when it holds neither binary', async () => {
      expect(await runner.resolveBinaryPath(dir)).toBe(dir);
    });

    it('reads the path through fs.promises', async () => {
      fs.writeFileSync(path.join(dir, 'steamcmd.exe'), '');
      const stat = vi.spyOn(fs.promises, 'stat');

      await runner.resolveBinaryPath(dir);

      expect(stat).toHaveBeenCalledWith(path.resolve(dir));
    });

    it('rejects when an existing path cannot be inspected for a reason other than absence', async () => {
      vi.spyOn(fs.promises, 'stat').mockRejectedValue(
        Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }),
      );

      await expect(runner.resolveBinaryPath(dir)).rejects.toThrow('EACCES');
    });

    it('returns the resolved path when the path cannot be inspected', async () => {
      vi.spyOn(fs.promises, 'stat').mockRejectedValue(
        Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }),
      );
      vi.spyOn(fs.promises, 'access').mockRejectedValue(
        Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }),
      );

      expect(await runner.resolveBinaryPath(dir)).toBe(path.resolve(dir));
    });
  });

  describe('2FA Challenge Detection & Dispatch (REQ-05, REQ-06)', () => {
    const fakeSettings: SteamSettings = {
      id: 'default',
      steamCmdPath:
        process.platform === 'win32' ? 'C:\\steamcmd\\steamcmd.exe' : '/usr/games/steamcmd',
      steamWorkshopPath: os.tmpdir(),
      steamMetaPath: os.tmpdir(),
      authMode: 'account',
      steamUsername: 'test_operator',
      steamPasswordEncrypted: null,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      branchPasswordEncrypted: null,
      sessionStatus: 'UNAUTHENTICATED',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const vaultKey = Buffer.alloc(32, 1);

    it('detects OTP challenge prompt from stdout and broadcasts event', async () => {
      const statusChangeSpy = vi.fn();
      const loginPromise = runner.spawnAuthenticatedLogin(fakeSettings, vaultKey, statusChangeSpy);
      await spawned();

      // Simulate stdout emitting OTP prompt
      mockProc.stdout.emit(
        'data',
        Buffer.from('Logging in user test_operator...\nEnter your Steam Guard code: '),
      );

      expect(statusChangeSpy).toHaveBeenCalledWith('CHALLENGE_REQUIRED');
      expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
        status: 'CHALLENGE_REQUIRED',
      });
      expect(mockHub.broadcast).toHaveBeenCalledWith(
        'steam.auth.challenge',
        expect.objectContaining({
          type: 'OTP_CODE',
          timeoutSeconds: 90,
        }),
      );

      mockProc.emit('close', 0);
      await loginPromise;
    });

    it('detects Mobile Push challenge prompt from stdout', async () => {
      const statusChangeSpy = vi.fn();
      const loginPromise = runner.spawnAuthenticatedLogin(fakeSettings, vaultKey, statusChangeSpy);
      await spawned();

      mockProc.stdout.emit(
        'data',
        Buffer.from('Please confirm the login in the Steam Mobile app on your phone.'),
      );

      expect(statusChangeSpy).toHaveBeenCalledWith('CHALLENGE_REQUIRED');
      expect(mockHub.broadcast).toHaveBeenCalledWith(
        'steam.auth.challenge',
        expect.objectContaining({
          type: 'MOBILE_PUSH',
          timeoutSeconds: 90,
        }),
      );

      mockProc.emit('close', 0);
      await loginPromise;
    });

    it('detects successful login and updates session status to AUTHENTICATED', async () => {
      const statusChangeSpy = vi.fn();
      const loginPromise = runner.spawnAuthenticatedLogin(fakeSettings, vaultKey, statusChangeSpy);
      await spawned();

      mockProc.stdout.emit('data', Buffer.from('Waiting for user info...OK\nLogged in OK\n'));

      expect(statusChangeSpy).toHaveBeenCalledWith('AUTHENTICATED');
      expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
        status: 'AUTHENTICATED',
      });

      mockProc.emit('close', 0);
      await loginPromise;
    });
  });

  describe('Challenge Response & Stdin Pipeline (GUARD-02)', () => {
    const fakeSettings: SteamSettings = {
      id: 'default',
      // Absolute on every host: a relative path is refused as unset (AC-8).
      steamCmdPath: path.join(os.tmpdir(), 'steamcmd', 'steamcmd.exe'),
      steamWorkshopPath: os.tmpdir(),
      steamMetaPath: os.tmpdir(),
      authMode: 'account',
      steamUsername: 'test_operator',
      steamPasswordEncrypted: null,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      branchPasswordEncrypted: null,
      sessionStatus: 'UNAUTHENTICATED',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it('pipes submitted OTP code to active process stdin', async () => {
      const loginPromise = runner.spawnAuthenticatedLogin(fakeSettings, Buffer.alloc(32));
      await spawned();

      mockProc.stdout.emit('data', Buffer.from('Enter your Steam Guard code: '));

      const challengeCall = vi
        .mocked(mockHub.broadcast)
        .mock.calls.find(call => call[0] === 'steam.auth.challenge');
      expect(challengeCall).toBeDefined();
      const challengeId = (challengeCall![1] as { challengeId: string }).challengeId;

      let pipedData = '';
      mockProc.stdin.on('data', chunk => {
        pipedData += chunk.toString();
      });

      runner.submitChallengeOtp(challengeId, '9X7K2');
      expect(pipedData).toBe('9X7K2\n');

      mockProc.emit('close', 0);
      await loginPromise;
    });

    it('throws CHALLENGE_NOT_FOUND_OR_EXPIRED when challengeId is unknown (GUARD-02)', () => {
      expect(() => runner.submitChallengeOtp('unknown-challenge-uuid', '8K9B2')).toThrow(
        'Challenge session not found or has expired.',
      );
    });

    it('throws CHALLENGE_PROCESS_INVALID when process is killed or stdin is dead (GUARD-02)', async () => {
      const loginPromise = runner.spawnAuthenticatedLogin(fakeSettings, Buffer.alloc(32));
      await spawned();
      mockProc.stdout.emit('data', Buffer.from('Enter your Steam Guard code: '));

      const challengeCall = vi
        .mocked(mockHub.broadcast)
        .mock.calls.find(call => call[0] === 'steam.auth.challenge');
      const challengeId = (challengeCall![1] as { challengeId: string }).challengeId;

      mockProc.killed = true;

      expect(() => runner.submitChallengeOtp(challengeId, '8K9B2')).toThrow(
        'SteamCMD process has already exited or stdin is unwritable.',
      );

      mockProc.emit('close', 0);
      await loginPromise;
    });

    it('abortChallenge terminates process with SIGTERM and broadcasts expiration', async () => {
      const loginPromise = runner.spawnAuthenticatedLogin(fakeSettings, Buffer.alloc(32));
      await spawned();
      mockProc.stdout.emit('data', Buffer.from('Enter your Steam Guard code: '));

      const challengeCall = vi
        .mocked(mockHub.broadcast)
        .mock.calls.find(call => call[0] === 'steam.auth.challenge');
      const challengeId = (challengeCall![1] as { challengeId: string }).challengeId;

      runner.abortChallenge(challengeId);

      expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
      expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.challenge.expired', {
        challengeId,
      });

      mockProc.emit('close', 0);
      await loginPromise;
    });

    it('abortChallenge leaves CHALLENGE_REQUIRED: stores and broadcasts UNAUTHENTICATED', async () => {
      const onStatusChange = vi.fn();
      const loginPromise = runner.spawnAuthenticatedLogin(
        fakeSettings,
        Buffer.alloc(32),
        onStatusChange,
      );
      await spawned();
      mockProc.stdout.emit('data', Buffer.from('Enter your Steam Guard code: '));

      const challengeCall = vi
        .mocked(mockHub.broadcast)
        .mock.calls.find(call => call[0] === 'steam.auth.challenge');
      const challengeId = (challengeCall![1] as { challengeId: string }).challengeId;

      runner.abortChallenge(challengeId);
      mockProc.emit('close', 0);
      await loginPromise;

      expect(onStatusChange).toHaveBeenLastCalledWith('UNAUTHENTICATED');
      expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
        status: 'UNAUTHENTICATED',
      });
    });

    it('throws CHALLENGE_NOT_FOUND_OR_EXPIRED when aborting unknown challengeId', () => {
      expect(() => runner.abortChallenge('unknown-challenge-uuid')).toThrow(
        'Challenge session not found or has expired.',
      );
    });

    it('enforces concurrency lock: rejects concurrent runs with TASK_CONCURRENCY_CONFLICT', async () => {
      const firstRun = runner.spawnAuthenticatedLogin(fakeSettings, Buffer.alloc(32));
      await spawned();

      await expect(runner.spawnAuthenticatedLogin(fakeSettings, Buffer.alloc(32))).rejects.toThrow(
        'Another Steam task is currently active.',
      );

      mockProc.emit('close', 0);
      await firstRun;
    });
  });

  describe('Diagnostics Probe Execution & Session Ticket Prioritization (REQ-07, REQ-12)', () => {
    let tempMetaDir: string;
    const testVaultKey = Buffer.alloc(32, 2);
    const fakeSettingsWithPassword: SteamSettings = {
      id: 'default',
      steamCmdPath:
        process.platform === 'win32' ? 'C:\\steamcmd\\steamcmd.exe' : '/usr/games/steamcmd',
      steamWorkshopPath: os.tmpdir(),
      steamMetaPath: os.tmpdir(),
      authMode: 'account',
      steamUsername: 'dayz_operator',
      steamPasswordEncrypted: null,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      branchPasswordEncrypted: null,
      sessionStatus: 'UNAUTHENTICATED',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    beforeEach(() => {
      tempMetaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-probe-'));
    });

    afterEach(() => {
      if (fs.existsSync(tempMetaDir)) {
        fs.rmSync(tempMetaDir, { recursive: true, force: true });
      }
    });

    type BuildProbeArgs = (s: SteamSettings, hasPassword: boolean) => string[];
    const buildArgs = (settings: SteamSettings, hasPassword: boolean) =>
      (runner as unknown as { buildProbeArgs: BuildProbeArgs }).buildProbeArgs(
        settings,
        hasPassword,
      );

    it('buildProbeArgs never contains a password and adds +@NoPromptForPassword only without a stored password (AC-1, AC-5)', () => {
      expect(buildArgs(fakeSettingsWithPassword, false)).toEqual([
        '+@ShutdownOnFailedCommand',
        '1',
        '+@NoPromptForPassword',
        '1',
        '+login',
        'dayz_operator',
        '+quit',
      ]);
      expect(buildArgs(fakeSettingsWithPassword, true)).toEqual([
        '+@ShutdownOnFailedCommand',
        '1',
        '+login',
        'dayz_operator',
        '+quit',
      ]);
    });

    it('buildProbeArgs does not depend on the meta path or the stored session status (AC-7)', () => {
      const missingMeta = {
        ...fakeSettingsWithPassword,
        steamMetaPath: path.join(tempMetaDir, 'missing'),
        sessionStatus: 'AUTHENTICATED' as const,
      };
      expect(buildArgs(missingMeta, true)).toEqual([
        '+@ShutdownOnFailedCommand',
        '1',
        '+login',
        'dayz_operator',
        '+quit',
      ]);
    });

    it('buildProbeArgs uses anonymous login for anonymous mode', () => {
      const args = buildArgs({ ...fakeSettingsWithPassword, authMode: 'anonymous' }, true);
      expect(args.slice(-3)).toEqual(['+login', 'anonymous', '+quit']);
    });

    it('executeChildProbe detects 2FA challenge, broadcasts SSE event, extends timeout to 90s, and handles OTP submission (REQ-12)', async () => {
      vi.useFakeTimers();
      try {
        const onStatusChangeSpy = vi.fn();
        const diagPromise = runner.runDiagnostics(
          {
            ...fakeSettingsWithPassword,
            steamMetaPath: tempMetaDir,
          },
          testVaultKey,
          onStatusChangeSpy,
        );
        await spawned();

        // 1. Emit OTP challenge prompt from child stdout
        mockProc.stdout.emit(
          'data',
          Buffer.from('Logging in user dayz_operator...\nEnter your Steam Guard code: '),
        );

        // 2. Verify challenge detected, status change triggered, and SSE events broadcasted
        expect(onStatusChangeSpy).toHaveBeenCalledWith('CHALLENGE_REQUIRED');
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
          status: 'CHALLENGE_REQUIRED',
        });
        expect(mockHub.broadcast).toHaveBeenCalledWith(
          'steam.auth.challenge',
          expect.objectContaining({
            type: 'OTP_CODE',
            timeoutSeconds: 90,
          }),
        );

        // 3. Verify timeout extension: Advance past initial 30s timeout (to 45s) -> should NOT time out
        await vi.advanceTimersByTimeAsync(45_000);
        expect(mockProc.killed).toBe(false);
        expect(mockProc.kill).not.toHaveBeenCalled();

        // 4. Handle OTP submission via pipeline
        const challengeCall = vi
          .mocked(mockHub.broadcast)
          .mock.calls.find(call => call[0] === 'steam.auth.challenge');
        expect(challengeCall).toBeDefined();
        const challengeId = (challengeCall![1] as { challengeId: string }).challengeId;

        let pipedData = '';
        mockProc.stdin.on('data', chunk => {
          pipedData += chunk.toString();
        });

        runner.submitChallengeOtp(challengeId, '6F3P1');
        expect(pipedData).toBe('6F3P1\n');

        // 5. Simulate login confirmation and process close
        mockProc.stdout.emit(
          'data',
          Buffer.from('Waiting for user info...OK\nLogged in OK\nSteamCMD version 1730000000\n'),
        );
        expect(onStatusChangeSpy).toHaveBeenCalledWith('AUTHENTICATED');
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
          status: 'AUTHENTICATED',
        });

        mockProc.emit('close', 0);
        const result = await diagPromise;

        expect(result.success).toBe(true);
        expect(result.connectionSuccess).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('expires an unanswered probe challenge after 90 seconds as EXPIRED, never as a sign-in failure (CR-8)', async () => {
      vi.useFakeTimers();
      try {
        const onStatusChangeSpy = vi.fn();
        const diagPromise = runner.runDiagnostics(
          {
            ...fakeSettingsWithPassword,
            steamMetaPath: tempMetaDir,
          },
          testVaultKey,
          onStatusChangeSpy,
        );
        await spawned();

        mockProc.stdout.emit('data', Buffer.from('Enter your Steam Guard code: '));
        const challengeId = (
          vi
            .mocked(mockHub.broadcast)
            .mock.calls.find(c => c[0] === 'steam.auth.challenge')![1] as {
            challengeId: string;
          }
        ).challengeId;

        await vi.advanceTimersByTimeAsync(91_000);
        mockProc.emit('close', null);

        const result = await diagPromise;
        expect(result.success).toBe(false);
        expect(result.connectionSuccess).toBe(false);
        expect(result.logs.some(l => l.includes('SteamCMD did not finish signing in'))).toBe(false);
        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(onStatusChangeSpy).toHaveBeenCalledWith('EXPIRED');
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', { status: 'EXPIRED' });
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.challenge.expired', {
          challengeId,
        });
        expect(
          vi.mocked(mockHub.broadcast).mock.calls.filter(c => c[0] === 'steam.auth.failed'),
        ).toHaveLength(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Password written at spawn and failure reporting (AC-1 to AC-3, AC-5 to AC-7, AC-9, AC-10, AC-12)', () => {
    const PASSWORD = 'Vault-Pass#2026';
    const NOT_FINISHED =
      'SteamCMD did not finish signing in. If a saved session exists, clear it and sign in again.';
    const vaultKey = Buffer.alloc(32, 7);
    let binaryDir: string;
    let write: ReturnType<typeof vi.spyOn>;

    const baseSettings = (): SteamSettings => ({
      id: 'default',
      steamCmdPath: path.join(binaryDir, 'steamcmd.exe'),
      steamWorkshopPath: os.tmpdir(),
      steamMetaPath: os.tmpdir(),
      authMode: 'account',
      steamUsername: 'dayz_operator',
      steamPasswordEncrypted: encryptVaultSecret(PASSWORD, vaultKey),
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      branchPasswordEncrypted: null,
      sessionStatus: 'UNAUTHENTICATED',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const noPassword = (): SteamSettings => ({ ...baseSettings(), steamPasswordEncrypted: null });
    const anonymous = (): SteamSettings => ({ ...baseSettings(), authMode: 'anonymous' });

    const out = (text: string) => mockProc.stdout.emit('data', Buffer.from(text));
    const spawnedArgs = () => mockSpawn.mock.calls[0]?.[1] as string[];
    const broadcasts = (event: string) =>
      vi
        .mocked(mockHub.broadcast)
        .mock.calls.filter(call => call[0] === event)
        .map(call => call[1]);

    const vdfWithAccount = (name: string) =>
      `"InstallConfigStore"\n{\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n\t\t\t"Steam"\n\t\t\t{\n\t\t\t\t"Accounts"\n\t\t\t\t{\n\t\t\t\t\t"${name}"\n\t\t\t\t\t{\n\t\t\t\t\t\t"SteamID"\t\t"7656"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n`;
    const writeVdf = (content: string) => {
      fs.mkdirSync(path.join(binaryDir, 'config'), { recursive: true });
      fs.writeFileSync(path.join(binaryDir, 'config', 'config.vdf'), content);
    };

    const UNDECRYPTABLE = 'The stored Steam password could not be decrypted';
    const UNUSABLE_PASSWORDS: [string, () => [SteamSettings, Buffer]][] = [
      ['wrong vault key', () => [baseSettings(), Buffer.alloc(32, 9)]],
      [
        'line feed in the password',
        () => [
          { ...baseSettings(), steamPasswordEncrypted: encryptVaultSecret('abc\ndef', vaultKey) },
          vaultKey,
        ],
      ],
      [
        'carriage return in the password',
        () => [
          { ...baseSettings(), steamPasswordEncrypted: encryptVaultSecret('abc\rdef', vaultKey) },
          vaultKey,
        ],
      ],
      [
        'trailing line break in the password',
        () => [
          { ...baseSettings(), steamPasswordEncrypted: encryptVaultSecret('abcdef\r\n', vaultKey) },
          vaultKey,
        ],
      ],
    ];

    beforeEach(() => {
      vi.useFakeTimers();
      binaryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-bin-'));
      fs.writeFileSync(path.join(binaryDir, 'steamcmd.exe'), '');
      write = vi.spyOn(mockProc.stdin, 'write');
    });

    afterEach(() => {
      vi.useRealTimers();
      fs.rmSync(binaryDir, { recursive: true, force: true });
    });

    describe('stored username that SteamCMD would read as a command (AC-5)', () => {
      const UNSAFE_USERNAME =
        'The stored Steam username is not valid. Enter the username again and save the settings';
      const UNSAFE_USERNAMES = ['+quit', 'na\u0000me', 'name\n', 'na\rme', 'na\u001fme'];
      const withUsername = (steamUsername: string): SteamSettings => ({
        ...baseSettings(),
        steamUsername,
      });

      it.each(UNSAFE_USERNAMES)(
        'refuses an interactive login before spawning and reports STEAM_LOGIN_FAILED (%j)',
        async steamUsername => {
          const statusChange = vi.fn();

          await expect(
            runner.spawnAuthenticatedLogin(withUsername(steamUsername), vaultKey, statusChange),
          ).resolves.toBeUndefined();

          expect(mockSpawn).not.toHaveBeenCalled();
          expect(write).not.toHaveBeenCalled();
          expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
          expect(broadcasts('steam.auth.failed')).toEqual([
            { code: 'STEAM_LOGIN_FAILED', reason: UNSAFE_USERNAME },
          ]);
          expect(runner.isBusy()).toBe(false);
        },
      );

      it.each(UNSAFE_USERNAMES)(
        'refuses an account diagnostics probe before spawning and logs the reason (%j)',
        async steamUsername => {
          const diag = runner.runDiagnostics(withUsername(steamUsername), vaultKey);
          // a run that wrongly starts SteamCMD would otherwise wait for this close
          mockProc.emit('close', 1);
          const result = await diag;

          expect(mockSpawn).not.toHaveBeenCalled();
          expect(result.connectionSuccess).toBeNull();
          expect(result.success).toBe(false);
          expect(result.logs.some(l => l.includes(UNSAFE_USERNAME))).toBe(true);
          expect(broadcasts('steam.auth.failed')).toEqual([
            { code: 'STEAM_LOGIN_FAILED', reason: UNSAFE_USERNAME },
          ]);
          expect(runner.isBusy()).toBe(false);
        },
      );

      it('refuses the unsafe username even when a session exists, before the password check', async () => {
        writeVdf(vdfWithAccount('+quit'));

        const diag = runner.runDiagnostics(
          { ...withUsername('+quit'), steamPasswordEncrypted: null },
          vaultKey,
        );
        mockProc.emit('close', 1);
        const result = await diag;

        expect(mockSpawn).not.toHaveBeenCalled();
        expect(result.logs.some(l => l.includes(UNSAFE_USERNAME))).toBe(true);
      });

      it('runs an anonymous probe with a stored unsafe username and never passes it to SteamCMD', async () => {
        const diag = runner.runDiagnostics({ ...anonymous(), steamUsername: '+quit' }, vaultKey);
        await spawned();

        expect(spawnedArgs()).toEqual([
          '+@ShutdownOnFailedCommand',
          '1',
          '+login',
          'anonymous',
          '+quit',
        ]);

        mockProc.emit('close', 0);
        const result = await diag;
        expect(broadcasts('steam.auth.failed')).toHaveLength(0);
        expect(result.connectionSuccess).toBe(true);
      });

      it('still starts an interactive login for an ordinary username', async () => {
        const login = runner.spawnAuthenticatedLogin(withUsername('a+b_operator'), vaultKey);
        await spawned();

        expect(spawnedArgs()).toEqual(['+login', 'a+b_operator', '+quit']);

        mockProc.emit('close', 0);
        await login;
      });

      it('does not give the unsafe-username reason when no username is stored', async () => {
        const login = runner.spawnAuthenticatedLogin(
          { ...baseSettings(), steamUsername: null },
          vaultKey,
        );
        await spawned();
        mockProc.emit('close', 0);
        await login;

        expect(broadcasts('steam.auth.failed')).not.toContainEqual(
          expect.objectContaining({ reason: UNSAFE_USERNAME }),
        );
      });
    });

    describe('runSession with a Steam account (DSM-00334)', () => {
      const COMMANDS = ['+app_update', '223350'];
      const session = (settings: SteamSettings, onStatusChange?: (s: string) => void) =>
        runner.runSession({
          settings,
          vaultKey,
          commands: COMMANDS,
          onStatusChange: onStatusChange as never,
        });

      it('refuses an unsafe stored username before spawning and reports STEAM_LOGIN_FAILED', async () => {
        const statusChange = vi.fn();
        const failure = session({ ...baseSettings(), steamUsername: '+quit' }, statusChange);

        await expect(failure).rejects.toMatchObject({
          errorCode: 'STEAM_LOGIN_FAILED',
          message:
            'The stored Steam username is not valid. Enter the username again and save the settings',
        });

        expect(mockSpawn).not.toHaveBeenCalled();
        expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
        expect(broadcasts('steam.auth.failed')).toEqual([
          { code: 'STEAM_LOGIN_FAILED', reason: expect.stringContaining('username is not valid') },
        ]);
        expect(runner.isBusy()).toBe(false);
      });

      it.each(UNUSABLE_PASSWORDS)(
        'refuses a stored password that cannot be sent (%s) before spawning',
        async (_name, build) => {
          const [settings, key] = build();

          await expect(
            runner.runSession({ settings, vaultKey: key, commands: COMMANDS }),
          ).rejects.toMatchObject({ errorCode: 'STEAM_LOGIN_FAILED', message: UNDECRYPTABLE });

          expect(mockSpawn).not.toHaveBeenCalled();
          expect(broadcasts('steam.auth.failed')).toEqual([
            { code: 'STEAM_LOGIN_FAILED', reason: UNDECRYPTABLE },
          ]);
          expect(runner.isBusy()).toBe(false);
        },
      );

      it('does not check the stored password when a saved session exists', async () => {
        writeVdf(vdfWithAccount('dayz_operator'));

        const run = runner.runSession({
          settings: baseSettings(),
          vaultKey: Buffer.alloc(32, 9),
          commands: COMMANDS,
        });
        await spawned();
        out('Logged in OK\n');
        mockProc.emit('close', 0);
        await run;

        expect(write).not.toHaveBeenCalled();
        expect(broadcasts('steam.auth.failed')).toEqual([]);
      });

      it('asks SteamCMD not to prompt for a password when none is stored', async () => {
        const run = session(noPassword());
        await spawned();

        expect(spawnedArgs()).toEqual([
          '+@ShutdownOnFailedCommand',
          '1',
          '+@NoPromptForPassword',
          '1',
          '+login',
          'dayz_operator',
          ...COMMANDS,
          '+quit',
        ]);

        mockProc.emit('close', 0);
        await run;
      });

      it('stores and broadcasts AUTHENTICATED when an account sign-in succeeds', async () => {
        const statusChange = vi.fn();
        const run = session(baseSettings(), statusChange);
        await spawned();

        out('Logged in OK\n');
        mockProc.emit('close', 0);
        await run;

        expect(statusChange).toHaveBeenCalledWith('AUTHENTICATED');
        expect(broadcasts('steam.auth.status')).toEqual([{ status: 'AUTHENTICATED' }]);
      });

      it('reports no session status for an anonymous run that logs in', async () => {
        const statusChange = vi.fn();
        const run = runner.runSession({
          settings: anonymous(),
          vaultKey,
          commands: COMMANDS,
          onStatusChange: statusChange,
        });
        await spawned();

        out('Logged in OK\n');
        mockProc.emit('close', 0);
        await run;

        expect(statusChange).not.toHaveBeenCalled();
        expect(broadcasts('steam.auth.status')).toEqual([]);
      });

      it('broadcasts a Steam Guard challenge and keeps the sign-in open past 90 s from the start', async () => {
        const run = session(baseSettings());
        await spawned();
        await vi.advanceTimersByTimeAsync(80_000);

        out('Enter your Steam Guard code: ');
        await vi.advanceTimersByTimeAsync(89_000);

        expect(broadcasts('steam.auth.challenge')).toHaveLength(1);
        expect(mockProc.kill).not.toHaveBeenCalled();

        mockProc.emit('close', null);
        await run;
      });

      it('reports a rejected password as UNAUTHENTICATED with STEAM_PASSWORD_REJECTED', async () => {
        const statusChange = vi.fn();
        const run = session(baseSettings(), statusChange);
        await spawned();

        out('FAILED login with result code Invalid Password\n');
        mockProc.emit('close', 5);
        const result = await run;

        expect(result.loginFailure).toBe('STEAM_PASSWORD_REJECTED');
        expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
        expect(broadcasts('steam.auth.failed')).toEqual([{ code: 'STEAM_PASSWORD_REJECTED' }]);
      });

      it('leaves the session status alone when an anonymous run fails to log in', async () => {
        const statusChange = vi.fn();
        const run = runner.runSession({
          settings: anonymous(),
          vaultKey,
          commands: COMMANDS,
          onStatusChange: statusChange,
        });
        await spawned();

        out('ERROR (Rate Limit Exceeded)\n');
        mockProc.emit('close', 5);
        await run;

        expect(statusChange).not.toHaveBeenCalled();
        expect(broadcasts('steam.auth.failed')).toEqual([]);
      });

      it('frees the runner when the started process has no pid and then errors', async () => {
        mockProc.pid = undefined;

        await expect(session(baseSettings())).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'STEAMCMD_START_FAILED',
        });
        mockProc.emit('error', new Error('spawn EACCES'));

        expect(runner.isBusy()).toBe(false);
      });

      it('rejects with STEAMCMD_START_FAILED and frees the runner when SteamCMD cannot be started', async () => {
        mockSpawn.mockImplementationOnce(() => {
          throw new Error('spawn boom');
        });

        await expect(session(baseSettings())).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'STEAMCMD_START_FAILED',
          message: 'SteamCMD could not be started.',
        });

        expect(runner.isBusy()).toBe(false);
      });
    });

    describe('SteamCMD home folder on linux (AC-6)', () => {
      const originalPlatform = process.platform;
      let home: string;

      const writeVdfIn = (target: string, content: string) => {
        fs.mkdirSync(path.join(target, 'config'), { recursive: true });
        fs.writeFileSync(path.join(target, 'config', 'config.vdf'), content);
      };

      beforeEach(() => {
        Object.defineProperty(process, 'platform', { value: 'linux' });
        home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-home-'));
        vi.spyOn(os, 'homedir').mockReturnValue(home);
      });

      afterEach(() => {
        Object.defineProperty(process, 'platform', { value: originalPlatform });
        vi.mocked(os.homedir).mockRestore();
        fs.rmSync(home, { recursive: true, force: true });
      });

      it('starts the diagnostics probe with HOME set to the binary folder', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        const options = mockSpawn.mock.calls[0]?.[2] as { env?: NodeJS.ProcessEnv };
        expect(options.env?.HOME).toBe(binaryDir);

        mockProc.emit('close', 0);
        await diag;
      });

      it('starts the interactive login with HOME set to the binary folder', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        const options = mockSpawn.mock.calls[0]?.[2] as { env?: NodeJS.ProcessEnv };
        expect(options.env?.HOME).toBe(binaryDir);

        mockProc.emit('close', 0);
        await login;
      });

      it('finds a session in <binary folder>/Steam/config/config.vdf and writes no password', async () => {
        writeVdfIn(path.join(binaryDir, 'Steam'), vdfWithAccount('dayz_operator'));

        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();
        mockProc.emit('close', 0);
        const result = await diag;

        expect(write).not.toHaveBeenCalled();
        expect(result.logs.some(l => l.includes('Saved session found: yes'))).toBe(true);
      });

      it('finds a session from an ssfn file in <binary folder>/Steam', async () => {
        fs.mkdirSync(path.join(binaryDir, 'Steam'));
        fs.writeFileSync(path.join(binaryDir, 'Steam', 'ssfn1234567890'), 'x');

        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();
        mockProc.emit('close', 0);
        const result = await diag;

        expect(result.logs.some(l => l.includes('Saved session found: yes'))).toBe(true);
      });

      it('ignores a session in the user home Steam folder and in the binary folder itself', async () => {
        writeVdfIn(path.join(home, 'Steam'), vdfWithAccount('dayz_operator'));
        writeVdf(vdfWithAccount('dayz_operator'));

        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();
        mockProc.emit('close', 0);
        const result = await diag;

        expect(write).toHaveBeenCalledWith(`${PASSWORD}\n`);
        expect(result.logs.some(l => l.includes('Saved session found: no'))).toBe(true);
      });

      it('clears only the session files in <binary folder>/Steam and leaves the user home untouched', async () => {
        const steamDir = path.join(binaryDir, 'Steam');
        writeVdfIn(steamDir, 'vdf');
        fs.writeFileSync(path.join(steamDir, 'config', 'config.vdf.bak'), 'bak');
        fs.writeFileSync(path.join(steamDir, 'ssfn111'), 'x');
        fs.writeFileSync(path.join(steamDir, 'keep.txt'), 'keep');
        fs.writeFileSync(path.join(binaryDir, 'ssfn222'), 'x');
        writeVdfIn(path.join(home, 'Steam'), 'decoy');
        fs.writeFileSync(path.join(home, 'Steam', 'ssfn333'), 'x');

        const result = await runner.clearSessionTokens(path.join(binaryDir, 'steamcmd.exe'));

        expect(result).toEqual({ success: true, clearedCount: 3 });
        expect(fs.existsSync(path.join(steamDir, 'config', 'config.vdf'))).toBe(false);
        expect(fs.existsSync(path.join(steamDir, 'config', 'config.vdf.bak'))).toBe(false);
        expect(fs.existsSync(path.join(steamDir, 'ssfn111'))).toBe(false);
        expect(fs.existsSync(path.join(steamDir, 'keep.txt'))).toBe(true);
        expect(fs.existsSync(path.join(binaryDir, 'ssfn222'))).toBe(true);
        expect(fs.readFileSync(path.join(home, 'Steam', 'config', 'config.vdf'), 'utf8')).toBe(
          'decoy',
        );
        expect(fs.existsSync(path.join(home, 'Steam', 'ssfn333'))).toBe(true);
      });
    });

    describe('process group on non-Windows (AC-3)', () => {
      const originalPlatform = process.platform;
      let killSpy: ReturnType<typeof vi.spyOn>;

      const setPlatform = (value: NodeJS.Platform) =>
        Object.defineProperty(process, 'platform', { value });
      const challengeIdOf = () =>
        (broadcasts('steam.auth.challenge')[0] as { challengeId: string }).challengeId;

      beforeEach(() => {
        killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);
        Object.assign(mockProc, { pid: 5150 });
      });

      afterEach(() => {
        killSpy.mockRestore();
        setPlatform(originalPlatform);
      });

      it('spawns the diagnostics probe in its own process group', async () => {
        setPlatform('linux');
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        expect(mockSpawn.mock.calls[0]?.[2]).toEqual(expect.objectContaining({ detached: true }));

        mockProc.emit('close', 0);
        await diag;
      });

      it('signals the whole group when a challenge is aborted', async () => {
        setPlatform('linux');
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Enter your Steam Guard code: ');

        runner.abortChallenge(challengeIdOf());

        expect(killSpy).toHaveBeenCalledWith(-5150, 'SIGTERM');
        expect(mockProc.kill).not.toHaveBeenCalled();

        mockProc.emit('close', null);
        await login;
      });

      it('signals the whole group when a challenge expires', async () => {
        setPlatform('linux');
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Enter your Steam Guard code: ');

        await vi.advanceTimersByTimeAsync(90_000);

        expect(killSpy).toHaveBeenCalledWith(-5150, 'SIGTERM');
        expect(mockProc.kill).not.toHaveBeenCalled();

        mockProc.emit('close', null);
        await login;
      });

      it('does not throw when the group is already gone on abort', async () => {
        setPlatform('linux');
        killSpy.mockImplementation(() => {
          throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
        });
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Enter your Steam Guard code: ');
        const challengeId = challengeIdOf();

        expect(() => runner.abortChallenge(challengeId)).not.toThrow();
        expect(broadcasts('steam.auth.challenge.expired')).toEqual([{ challengeId }]);

        mockProc.emit('close', null);
        await login;
      });

      it('kills the child itself, not a group, on Windows', async () => {
        setPlatform('win32');
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Enter your Steam Guard code: ');

        expect(mockSpawn.mock.calls[0]?.[2]).toEqual(expect.objectContaining({ detached: false }));

        runner.abortChallenge(challengeIdOf());

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(killSpy).not.toHaveBeenCalled();

        mockProc.emit('close', null);
        await login;
      });
    });

    describe('interactive login', () => {
      it('starts SteamCMD with the user name only, never the password (AC-1, AC-5)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        expect(spawnedArgs()).toEqual(['+login', 'dayz_operator', '+quit']);
        expect(JSON.stringify(mockSpawn.mock.calls[0])).not.toContain(PASSWORD);

        mockProc.emit('close', 0);
        await login;
      });

      it('adds +@NoPromptForPassword 1 only when no password is stored (AC-5)', async () => {
        const login = runner.spawnAuthenticatedLogin(noPassword(), vaultKey);
        await spawned();

        const args = spawnedArgs();
        expect(args.indexOf('+@NoPromptForPassword')).toBeGreaterThanOrEqual(0);
        expect(args[args.indexOf('+@NoPromptForPassword') + 1]).toBe('1');
        expect(args).toContain('+login');
        expect(args).toContain('dayz_operator');

        mockProc.emit('close', 0);
        await login;
      });

      it('writes the password and one line break once right after the start when no session exists (AC-2)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith(`${PASSWORD}\n`);

        out('Logging in user dayz_operator...\npassword: ');
        expect(write).toHaveBeenCalledTimes(1);

        mockProc.emit('close', 0);
        await login;
      });

      it('writes the password when the stored status is AUTHENTICATED and no session files exist (AC-7)', async () => {
        const login = runner.spawnAuthenticatedLogin(
          { ...baseSettings(), sessionStatus: 'AUTHENTICATED' },
          vaultKey,
        );
        await spawned();

        expect(write).toHaveBeenCalledWith(`${PASSWORD}\n`);

        mockProc.emit('close', 0);
        await login;
      });

      it('writes nothing when an ssfn file exists in the binary folder (AC-2, AC-6)', async () => {
        fs.writeFileSync(path.join(binaryDir, 'ssfn123456'), 'x');
        const statusChange = vi.fn();
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
        await spawned();

        out('Logging in user dayz_operator...\nWaiting for user info...OK\n');
        await vi.advanceTimersByTimeAsync(60_000);

        expect(write).not.toHaveBeenCalled();
        expect(statusChange).toHaveBeenCalledWith('AUTHENTICATED');
        expect(broadcasts('steam.auth.failed')).toHaveLength(0);

        mockProc.emit('close', 0);
        await login;
      });

      it('writes nothing when config.vdf lists the account, ignoring case (AC-6)', async () => {
        writeVdf(vdfWithAccount('DAYZ_OPERATOR'));
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        expect(write).not.toHaveBeenCalled();

        mockProc.emit('close', 0);
        await login;
      });

      it('still writes the password when config.vdf lists only another account (AC-6)', async () => {
        writeVdf(vdfWithAccount('someone_else'));
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        expect(write).toHaveBeenCalledWith(`${PASSWORD}\n`);

        mockProc.emit('close', 0);
        await login;
      });

      it('writes nothing when no password is stored', async () => {
        const login = runner.spawnAuthenticatedLogin(noPassword(), vaultKey);
        await spawned();

        expect(write).not.toHaveBeenCalled();

        mockProc.emit('close', 0);
        await login;
      });

      it.each(UNUSABLE_PASSWORDS)(
        'does not start SteamCMD and reports STEAM_LOGIN_FAILED when the stored password is unusable: %s (CR-10, SR-7)',
        async (_label, make) => {
          const [settings, key] = make();
          const statusChange = vi.fn();

          await expect(
            runner.spawnAuthenticatedLogin(settings, key, statusChange),
          ).resolves.toBeUndefined();

          expect(mockSpawn).not.toHaveBeenCalled();
          expect(write).not.toHaveBeenCalled();
          expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
          expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
            status: 'UNAUTHENTICATED',
          });
          expect(broadcasts('steam.auth.failed')).toEqual([
            { code: 'STEAM_LOGIN_FAILED', reason: UNDECRYPTABLE },
          ]);
          expect(runner.isBusy()).toBe(false);
        },
      );

      it('writes nothing when stdin is not writable', async () => {
        mockProc.stdin.writable = false;
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        expect(write).not.toHaveBeenCalled();

        mockProc.emit('close', 0);
        await login;
      });

      it('on Invalid Password stops the process, sets UNAUTHENTICATED and broadcasts STEAM_PASSWORD_REJECTED (AC-9)', async () => {
        const statusChange = vi.fn();
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
        await spawned();

        out('FAILED login with result code Invalid Password\nERROR (Invalid Password)\n');
        mockProc.emit('close', null);
        await login;

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
          status: 'UNAUTHENTICATED',
        });
        expect(broadcasts('steam.auth.failed')).toEqual([{ code: 'STEAM_PASSWORD_REJECTED' }]);
        expect(runner.isBusy()).toBe(false);
      });

      it('broadcasts STEAM_LOGIN_FAILED with only the reason for another ERROR line (AC-12)', async () => {
        const statusChange = vi.fn();
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
        await spawned();

        out('Logging in user dayz_operator...ERROR (Rate Limit Exceeded)\n');
        mockProc.emit('close', null);
        await login;

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
        expect(broadcasts('steam.auth.failed')).toEqual([
          { code: 'STEAM_LOGIN_FAILED', reason: 'Rate Limit Exceeded' },
        ]);
      });

      it('broadcasts the failure only once when the driver sees several errors and the close', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        out('ERROR (Invalid Password)\n');
        out('ERROR (Other)\n');
        mockProc.emit('close', null);
        await login;

        expect(broadcasts('steam.auth.failed')).toHaveLength(1);
        expect(broadcasts('steam.auth.status')).toEqual([{ status: 'UNAUTHENTICATED' }]);
      });

      it('after 90 seconds with no outcome stops the process and broadcasts STEAM_LOGIN_FAILED with the did-not-finish reason (AC-10)', async () => {
        const statusChange = vi.fn();
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
        await spawned();

        await vi.advanceTimersByTimeAsync(89_999);
        expect(mockProc.kill).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
          status: 'UNAUTHENTICATED',
        });
        expect(broadcasts('steam.auth.failed')).toEqual([
          { code: 'STEAM_LOGIN_FAILED', reason: NOT_FINISHED },
        ]);

        mockProc.emit('close', null);
        await login;
        expect(broadcasts('steam.auth.failed')).toHaveLength(1);
        expect(runner.isBusy()).toBe(false);
      });

      it('extends the login timeout after a Steam Guard challenge (SR-3)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Enter your Steam Guard code: ');

        await vi.advanceTimersByTimeAsync(45_000);

        expect(mockProc.kill).not.toHaveBeenCalled();
        expect(broadcasts('steam.auth.failed')).toHaveLength(0);

        mockProc.emit('close', 0);
        await login;
      });

      it('lets the challenge timer own the 90 s expiry: EXPIRED and challenge expired, no sign-in failure (CR-8)', async () => {
        const statusChange = vi.fn();
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
        await spawned();
        out('Enter your Steam Guard code: ');
        const challengeId = (broadcasts('steam.auth.challenge')[0] as { challengeId: string })
          .challengeId;

        await vi.advanceTimersByTimeAsync(90_000);

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(statusChange).toHaveBeenCalledWith('EXPIRED');
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', { status: 'EXPIRED' });
        expect(broadcasts('steam.auth.challenge.expired')).toEqual([{ challengeId }]);
        expect(broadcasts('steam.auth.failed')).toHaveLength(0);

        mockProc.emit('close', null);
        await login;
        await vi.advanceTimersByTimeAsync(0);
        expect(broadcasts('steam.auth.failed')).toHaveLength(0);
        expect(runner.isBusy()).toBe(false);
      });

      it('reports no sign-in failure when the process closes after a challenge: abort and expiry own their events (CR-9)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Enter your Steam Guard code: ');

        mockProc.emit('close', 0);
        await login;
        await vi.advanceTimersByTimeAsync(0);

        expect(broadcasts('steam.auth.failed')).toHaveLength(0);
      });

      it('kills quietly with no failure event when the timeout expires after success (SR-3)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Logged in OK\n');

        await vi.advanceTimersByTimeAsync(90_000);

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(broadcasts('steam.auth.failed')).toHaveLength(0);

        mockProc.emit('close', null);
        await login;
      });

      it.each([
        [0, 'SteamCMD ended without signing in (exit code 0)'],
        [2, 'SteamCMD ended without signing in (exit code 2)'],
        [null, 'SteamCMD ended without signing in (exit code unknown)'],
      ])(
        'when the process closes with code %j before any outcome, broadcasts STEAM_LOGIN_FAILED "%s" (AC-10)',
        async (code, reason) => {
          const statusChange = vi.fn();
          const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
          await spawned();

          mockProc.emit('close', code);
          await login;
          await vi.advanceTimersByTimeAsync(0);

          expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
          expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
            status: 'UNAUTHENTICATED',
          });
          expect(broadcasts('steam.auth.failed')).toEqual([{ code: 'STEAM_LOGIN_FAILED', reason }]);
          expect(runner.isBusy()).toBe(false);
        },
      );

      it('reports no failure when the process closes after a success', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Logged in OK\n');
        mockProc.emit('close', 0);
        await login;
        await vi.advanceTimersByTimeAsync(0);

        expect(broadcasts('steam.auth.failed')).toHaveLength(0);
      });

      it('does not throw when stdin emits an error after the password was written (CR-1)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        expect(() => mockProc.stdin.emit('error', new Error('write EPIPE'))).not.toThrow();

        mockProc.emit('close', 0);
        await login;
      });

      it('does not throw when stdin emits an error after an OTP code was submitted (CR-1)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Enter your Steam Guard code: ');
        const challengeId = (broadcasts('steam.auth.challenge')[0] as { challengeId: string })
          .challengeId;

        runner.submitChallengeOtp(challengeId, '9X7K2');

        expect(() => mockProc.stdin.emit('error', new Error('write EPIPE'))).not.toThrow();

        mockProc.emit('close', 0);
        await login;
      });

      describe('Steam Guard prompt written only to console_log.txt', () => {
        const logFile = () => path.join(binaryDir, 'logs', 'console_log.txt');
        const log = (text: string) => fs.appendFileSync(logFile(), text);

        beforeEach(() => {
          fs.mkdirSync(path.join(binaryDir, 'logs'));
          fs.writeFileSync(logFile(), '[2026-12-08 23:00:00] older run\n');
        });

        it('sets CHALLENGE_REQUIRED and keeps SteamCMD running for the 90 s challenge (AC-1)', async () => {
          const statusChange = vi.fn();
          const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
          await spawned();
          out(
            "Steam Console Client (c) Valve Corporation - version 1794537082\r\n-- type 'quit' to exit --\r\n",
          );

          log('[2026-12-08 23:24:02] Steam Guard code:');
          await vi.advanceTimersByTimeAsync(200);

          expect(statusChange).toHaveBeenCalledWith('CHALLENGE_REQUIRED');
          expect(broadcasts('steam.auth.challenge')).toEqual([
            expect.objectContaining({ type: 'OTP_CODE', timeoutSeconds: 90 }),
          ]);

          await vi.advanceTimersByTimeAsync(60_000);
          expect(mockProc.kill).not.toHaveBeenCalled();
          expect(broadcasts('steam.auth.failed')).toHaveLength(0);

          mockProc.emit('close', null);
          await login;
        });

        it('writes the submitted code to stdin and becomes AUTHENTICATED on the OK in the log (AC-2)', async () => {
          const statusChange = vi.fn();
          const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
          await spawned();
          log('[2026-12-08 23:24:02] Steam Guard code:');
          await vi.advanceTimersByTimeAsync(200);
          const challengeId = (broadcasts('steam.auth.challenge')[0] as { challengeId: string })
            .challengeId;

          runner.submitChallengeOtp(challengeId, '9X7K2');
          log(
            "\n[2026-12-08 23:24:20] Logging in user 'dayz_operator' [U:1:0] to Steam Public...\n" +
              '[2026-12-08 23:24:21] OK\n',
          );
          await vi.advanceTimersByTimeAsync(200);

          expect(write).toHaveBeenLastCalledWith('9X7K2\n');
          expect(statusChange).toHaveBeenLastCalledWith('AUTHENTICATED');
          expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
            status: 'AUTHENTICATED',
          });
          expect(broadcasts('steam.auth.failed')).toHaveLength(0);

          mockProc.emit('close', 0);
          await login;
        });
      });

      it('reports STEAM_LOGIN_FAILED with a fixed reason when SteamCMD cannot be started (CR-4)', async () => {
        const statusChange = vi.fn();
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey, statusChange);
        await spawned();

        mockProc.emit(
          'error',
          Object.assign(new Error('spawn C:\\secret\\path\\steamcmd.exe ENOENT'), {
            code: 'ENOENT',
          }),
        );
        await login;
        await vi.advanceTimersByTimeAsync(0);

        expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
        expect(mockHub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
          status: 'UNAUTHENTICATED',
        });
        expect(broadcasts('steam.auth.failed')).toEqual([
          { code: 'STEAM_LOGIN_FAILED', reason: 'SteamCMD could not be started' },
        ]);
        expect(JSON.stringify(vi.mocked(mockHub.broadcast).mock.calls)).not.toContain('secret');
        expect(runner.isBusy()).toBe(false);
      });

      it('rejects a sign-in whose process has no pid, and frees the runner', async () => {
        mockProc.pid = undefined;

        await expect(
          runner.spawnAuthenticatedLogin(baseSettings(), vaultKey),
        ).rejects.toMatchObject({ statusCode: 409, errorCode: 'STEAMCMD_START_FAILED' });
        mockProc.emit('error', new Error('spawn EACCES'));

        expect(runner.isBusy()).toBe(false);
      });

      it('rejects with STEAMCMD_START_FAILED and frees the runner when spawn throws synchronously (CR-4)', async () => {
        mockSpawn.mockImplementationOnce(() => {
          throw new Error('spawn boom');
        });

        await expect(
          runner.spawnAuthenticatedLogin(baseSettings(), vaultKey),
        ).rejects.toMatchObject({
          statusCode: 409,
          errorCode: 'STEAMCMD_START_FAILED',
          message: 'SteamCMD could not be started.',
        });

        expect(runner.isBusy()).toBe(false);
      });

      it('stays busy until the child closes after a failure, so a second login or probe is refused (CR-5, SR-4)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('ERROR (Invalid Password)\n');

        expect(runner.isBusy()).toBe(true);
        await expect(runner.spawnAuthenticatedLogin(baseSettings(), vaultKey)).rejects.toThrow(
          'Another Steam task is currently active.',
        );
        await expect(runner.runDiagnostics(baseSettings(), vaultKey)).rejects.toThrow(
          'Another Steam task or diagnostic run is currently in progress.',
        );

        mockProc.emit('close', null);
        await login;
        await vi.advanceTimersByTimeAsync(0);
        expect(runner.isBusy()).toBe(false);
      });

      it('stays busy after success until the child closes (CR-5, SR-4)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();
        out('Logged in OK\n');

        expect(runner.isBusy()).toBe(true);
        await expect(runner.spawnAuthenticatedLogin(baseSettings(), vaultKey)).rejects.toThrow(
          'Another Steam task is currently active.',
        );

        mockProc.emit('close', 0);
        await login;
        await vi.advanceTimersByTimeAsync(0);
        expect(runner.isBusy()).toBe(false);
      });

      it('never puts the password into events, even when SteamCMD echoes it (AC-3)', async () => {
        const login = runner.spawnAuthenticatedLogin(baseSettings(), vaultKey);
        await spawned();

        out(`ERROR (rejected ${PASSWORD})\n`);
        mockProc.emit('close', null);
        await login;

        const failed = broadcasts('steam.auth.failed');
        expect(failed).toHaveLength(1);
        expect(JSON.stringify(vi.mocked(mockHub.broadcast).mock.calls)).not.toContain(PASSWORD);
        expect(JSON.stringify(failed)).toContain('SteamCMD reported a sign-in error');
      });
    });

    describe('unset Steam paths (AC-8, AC-10, AC-11)', () => {
      let aegisCwd: string;
      let paths: {
        validateSteamCmdPath: ReturnType<typeof vi.fn>;
        validateStoragePath: ReturnType<typeof vi.fn>;
        getAvailableDiskSpace: ReturnType<typeof vi.fn>;
        validateLexicalPath: ReturnType<typeof vi.fn>;
      };
      let pathsRunner: SteamRunnerService;
      const spawnCwd = () => (mockSpawn.mock.calls[0]?.[2] as { cwd?: string }).cwd;

      beforeEach(() => {
        // The Aegis working directory, with a SteamCMD and a session next to it.
        // process.chdir is not allowed in worker threads; path.resolve reads process.cwd().
        aegisCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-aegis-cwd-'));
        for (const file of ['steamcmd.exe', 'steamcmd.sh', 'ssfn1']) {
          fs.writeFileSync(path.join(aegisCwd, file), 'x');
        }
        fs.mkdirSync(path.join(aegisCwd, 'config'));
        fs.writeFileSync(path.join(aegisCwd, 'config', 'config.vdf'), 'vdf');
        fs.mkdirSync(path.join(aegisCwd, 'Steam', 'config'), { recursive: true });
        fs.writeFileSync(path.join(aegisCwd, 'Steam', 'ssfn2'), 'x');
        fs.writeFileSync(path.join(aegisCwd, 'Steam', 'config', 'config.vdf'), 'vdf');
        vi.spyOn(process, 'cwd').mockReturnValue(aegisCwd);

        paths = {
          validateSteamCmdPath: vi.fn().mockResolvedValue({ valid: true }),
          validateStoragePath: vi.fn().mockResolvedValue({ valid: true, freeBytes: 5 }),
          getAvailableDiskSpace: vi.fn().mockResolvedValue(999),
          validateLexicalPath: vi.fn().mockReturnValue({ valid: true }),
        };
        pathsRunner = new SteamRunnerService(mockHub, paths as unknown as SteamPathService);
      });

      afterEach(() => {
        vi.mocked(process.cwd).mockRestore();
        fs.rmSync(aegisCwd, { recursive: true, force: true });
      });

      const sessionFilesRemain = () => {
        expect(fs.existsSync(path.join(aegisCwd, 'ssfn1'))).toBe(true);
        expect(fs.existsSync(path.join(aegisCwd, 'config', 'config.vdf'))).toBe(true);
        expect(fs.existsSync(path.join(aegisCwd, 'Steam', 'ssfn2'))).toBe(true);
        expect(fs.existsSync(path.join(aegisCwd, 'Steam', 'config', 'config.vdf'))).toBe(true);
      };

      it.each([
        ['win32', 'unset', null],
        ['win32', 'empty', ''],
        ['win32', 'relative', 'steamcmd.exe'],
        ['linux', 'unset', null],
        ['linux', 'empty', ''],
        ['linux', 'relative', 'steamcmd.sh'],
      ] as const)(
        'on %s refuses to clear the session for an %s SteamCMD path and deletes nothing in the working directory',
        async (platform, _name, value) => {
          Object.defineProperty(process, 'platform', { value: platform });

          await expect(runner.clearSessionTokens(value)).rejects.toMatchObject({
            statusCode: 409,
            errorCode: 'INVALID_STEAMCMD_PATH',
          });
          sessionFilesRemain();
        },
      );

      it.each([
        ['unset', null],
        ['empty', ''],
      ] as const)(
        'refuses to resolve an %s SteamCMD path to the working directory',
        async (_n, v) => {
          await expect(runner.resolveBinaryPath(v)).rejects.toMatchObject({
            errorCode: 'INVALID_STEAMCMD_PATH',
          });
        },
      );

      it('starts no login process for an unset SteamCMD path', async () => {
        await expect(
          runner.spawnAuthenticatedLogin({ ...baseSettings(), steamCmdPath: null }, vaultKey),
        ).rejects.toMatchObject({ errorCode: 'INVALID_STEAMCMD_PATH' });
        expect(mockSpawn).not.toHaveBeenCalled();
        sessionFilesRemain();
      });

      it('starts no diagnostics process for an unset SteamCMD path', async () => {
        await expect(
          runner.runDiagnostics({ ...baseSettings(), steamCmdPath: null }, vaultKey),
        ).rejects.toMatchObject({ errorCode: 'INVALID_STEAMCMD_PATH' });
        expect(mockSpawn).not.toHaveBeenCalled();
      });

      it('reports an uninspectable SteamCMD binary as invalid without throwing or staying busy (CR-1)', async () => {
        const binary = baseSettings().steamCmdPath;
        const realStat = fs.promises.stat.bind(fs.promises);
        vi.spyOn(fs.promises, 'stat').mockImplementation(async (target, options) => {
          if (target === binary) {
            throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
          }
          return realStat(target, options);
        });
        const realRunner = new SteamRunnerService(mockHub, new SteamPathService());

        const result = await realRunner.runDiagnostics(baseSettings(), vaultKey);

        expect(result.steamCmdValid).toBe(false);
        expect(result.success).toBe(false);
        expect(result.connectionSuccess).toBeNull();
        expect(mockSpawn).not.toHaveBeenCalled();
        expect(realRunner.isBusy()).toBe(false);
        vi.mocked(fs.promises.stat).mockRestore();
      });

      it.each([
        ['diagnostics', 'unset', null],
        ['diagnostics', 'relative', 'steamcmd.exe'],
        ['login', 'unset', null],
        ['login', 'relative', 'steamcmd.exe'],
      ] as const)(
        'releases the busy flag after refusing %s for an %s SteamCMD path',
        async (operation, _name, steamCmdPath) => {
          const start = (settings: SteamSettings) =>
            operation === 'diagnostics'
              ? runner.runDiagnostics(settings, vaultKey)
              : runner.spawnAuthenticatedLogin(settings, vaultKey);

          await expect(start({ ...baseSettings(), steamCmdPath })).rejects.toMatchObject({
            errorCode: 'INVALID_STEAMCMD_PATH',
          });
          expect(runner.isBusy()).toBe(false);

          const next = start(baseSettings());
          await spawned();
          mockProc.emit('close', 0);
          await expect(next).resolves.not.toThrow();
        },
      );

      it.each([
        ['Meta', { steamMetaPath: null }],
        ['Workshop', { steamWorkshopPath: null }],
        ['Meta', { steamMetaPath: '' }],
      ] as const)(
        'reports an unset %s folder as not configured and still succeeds',
        async (label, unset) => {
          const diag = pathsRunner.runDiagnostics({ ...baseSettings(), ...unset }, vaultKey);
          await spawned();
          out('Logged in OK\n');
          mockProc.emit('close', 0);
          const result = await diag;

          const key = label === 'Meta' ? 'meta' : 'workshop';
          expect(result[`${key}PathWritable`]).toBe(false);
          expect(result[`${key}FreeBytes`]).toBeNull();
          expect(result.logs.some(l => l.endsWith(`${label} path check: NOT CONFIGURED`))).toBe(
            true,
          );
          expect(result.success).toBe(true);
          expect(paths.validateStoragePath).not.toHaveBeenCalledWith(null);
          expect(paths.validateStoragePath).not.toHaveBeenCalledWith('');
          expect(paths.getAvailableDiskSpace).not.toHaveBeenCalled();
        },
      );

      it('never reports the free space of the working directory for an unset folder', async () => {
        const diag = pathsRunner.runDiagnostics(
          { ...baseSettings(), steamWorkshopPath: null, steamMetaPath: null },
          vaultKey,
        );
        await spawned();
        out('Logged in OK\n');
        mockProc.emit('close', 0);
        const result = await diag;

        expect([result.workshopFreeBytes, result.metaFreeBytes]).toEqual([null, null]);
        expect(paths.getAvailableDiskSpace).not.toHaveBeenCalled();
        expect(paths.validateStoragePath).not.toHaveBeenCalled();
      });

      it('fails diagnostics when a configured folder is not writable', async () => {
        paths.validateStoragePath.mockResolvedValue({ valid: false, freeBytes: 5 });
        const diag = pathsRunner.runDiagnostics(
          { ...baseSettings(), steamWorkshopPath: null, steamMetaPath: os.tmpdir() },
          vaultKey,
        );
        await spawned();
        out('Logged in OK\n');
        mockProc.emit('close', 0);
        const result = await diag;

        expect(result.connectionSuccess).toBe(true);
        expect(result.metaPathWritable).toBe(false);
        expect(result.success).toBe(false);
      });

      it.each([
        ['unset', null],
        ['missing', 'missing'],
      ] as const)(
        'starts diagnostics in the binary folder when the working folder is %s (AC-11)',
        async (_n, meta) => {
          const steamMetaPath = meta && path.join(binaryDir, 'no-such-meta');
          const diag = runner.runDiagnostics({ ...baseSettings(), steamMetaPath }, vaultKey);
          await spawned();

          expect(spawnCwd()).toBe(binaryDir);

          mockProc.emit('close', 0);
          await diag;
        },
      );

      it('starts the login in the binary folder when the working folder is unset (AC-11)', async () => {
        const login = runner.spawnAuthenticatedLogin(
          { ...baseSettings(), steamMetaPath: null },
          vaultKey,
        );
        await spawned();

        expect(spawnCwd()).toBe(binaryDir);
        expect(spawnCwd()).not.toBe(aegisCwd);

        mockProc.emit('close', 0);
        await login;
      });

      it('starts the login in the working folder when it exists (AC-11)', async () => {
        const meta = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-meta-'));
        try {
          const login = runner.spawnAuthenticatedLogin(
            { ...baseSettings(), steamMetaPath: meta },
            vaultKey,
          );
          await spawned();

          expect(spawnCwd()).toBe(meta);

          mockProc.emit('close', 0);
          await login;
        } finally {
          fs.rmSync(meta, { recursive: true, force: true });
        }
      });
    });

    describe('diagnostics probe', () => {
      it('reports null free space, and logs it, when the volume cannot be measured', async () => {
        const unknownSpacePaths = {
          validateSteamCmdPath: vi.fn().mockResolvedValue({ valid: true }),
          validateStoragePath: vi.fn().mockResolvedValue({ valid: true }),
          getAvailableDiskSpace: vi.fn().mockResolvedValue(undefined),
          validateLexicalPath: vi.fn().mockReturnValue({ valid: true }),
        } as unknown as SteamPathService;
        const unknownRunner = new SteamRunnerService(mockHub, unknownSpacePaths);

        const diag = unknownRunner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();
        mockProc.emit('close', 0);
        const result = await diag;

        expect(result.workshopFreeBytes).toBeNull();
        expect(result.metaFreeBytes).toBeNull();
        expect(result.logs.some(line => line.includes('free space unknown'))).toBe(true);
      });

      it('starts SteamCMD without the password in the arguments (AC-1)', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        expect(JSON.stringify(mockSpawn.mock.calls[0])).not.toContain(PASSWORD);
        expect(spawnedArgs()).toEqual([
          '+@ShutdownOnFailedCommand',
          '1',
          '+login',
          'dayz_operator',
          '+quit',
        ]);

        mockProc.emit('close', 0);
        await diag;
      });

      it('adds +@NoPromptForPassword 1 when no password is stored (AC-5)', async () => {
        const diag = runner.runDiagnostics(noPassword(), vaultKey);
        await spawned();

        expect(spawnedArgs()).toEqual([
          '+@ShutdownOnFailedCommand',
          '1',
          '+@NoPromptForPassword',
          '1',
          '+login',
          'dayz_operator',
          '+quit',
        ]);

        mockProc.emit('close', 0);
        await diag;
      });

      it('writes the password once right after the start when no session exists (AC-2)', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith(`${PASSWORD}\n`);

        out('password: ');
        expect(write).toHaveBeenCalledTimes(1);

        out('Logged in OK\n');
        mockProc.emit('close', 0);
        await diag;
      });

      it('writes the password when the stored status is AUTHENTICATED and the binary folder has no session (AC-7)', async () => {
        const diag = runner.runDiagnostics(
          { ...baseSettings(), sessionStatus: 'AUTHENTICATED' },
          vaultKey,
        );
        await spawned();

        expect(write).toHaveBeenCalledWith(`${PASSWORD}\n`);

        out('Logged in OK\n');
        mockProc.emit('close', 0);
        await diag;
      });

      it('writes nothing and logs "Saved session found: yes" when a session exists (AC-6)', async () => {
        fs.writeFileSync(path.join(binaryDir, 'ssfn1'), 'x');
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        out('Waiting for user info...OK\n');
        mockProc.emit('close', 0);
        const result = await diag;

        expect(write).not.toHaveBeenCalled();
        expect(result.connectionSuccess).toBe(true);
        expect(result.logs.some(l => l.includes('Saved session found: yes'))).toBe(true);
      });

      it('logs "Saved session found: no" when no session exists', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        out('Logged in OK\n');
        mockProc.emit('close', 0);
        const result = await diag;

        expect(result.logs.some(l => l.includes('Saved session found: no'))).toBe(true);
      });

      it.each(UNUSABLE_PASSWORDS)(
        'does not start SteamCMD and logs the reason when the stored password is unusable: %s (CR-10, SR-7)',
        async (_label, make) => {
          const [settings, key] = make();

          const diag = runner.runDiagnostics(settings, key);
          // a run that wrongly starts SteamCMD would otherwise wait for this close
          mockProc.emit('close', 1);
          const result = await diag;

          expect(mockSpawn).not.toHaveBeenCalled();
          expect(write).not.toHaveBeenCalled();
          expect(result.connectionSuccess).toBeNull();
          expect(result.success).toBe(false);
          expect(result.logs.some(l => l.includes(UNDECRYPTABLE))).toBe(true);
          expect(runner.isBusy()).toBe(false);
        },
      );

      it('reports connectionSuccess null when the process cannot be started', async () => {
        mockSpawn.mockImplementationOnce(() => {
          throw new Error('spawn boom');
        });

        const result = await runner.runDiagnostics(baseSettings(), vaultKey);

        expect(result.connectionSuccess).toBeNull();
        expect(result.success).toBe(false);
        expect(runner.isBusy()).toBe(false);
      });

      it('expires an unanswered probe challenge as EXPIRED, never as a sign-in failure (CR-8)', async () => {
        const statusChange = vi.fn();
        const diag = runner.runDiagnostics(baseSettings(), vaultKey, statusChange);
        await spawned();
        out('Enter your Steam Guard code: ');

        await vi.advanceTimersByTimeAsync(90_000);
        mockProc.emit('close', null);
        const result = await diag;

        expect(statusChange).toHaveBeenCalledWith('EXPIRED');
        expect(broadcasts('steam.auth.challenge.expired')).toHaveLength(1);
        expect(broadcasts('steam.auth.failed')).toHaveLength(0);
        expect(result.logs.some(l => l.includes('did not finish signing in'))).toBe(false);
        expect(result.connectionSuccess).toBe(false);
      });

      it.each([
        ['an ERROR line', 'Rate Limit Exceeded'],
        ['the 90 second limit', NOT_FINISHED],
      ])(
        'an anonymous probe that fails with %s only logs the reason: no status change, no events (Q-2)',
        async (kind, reason) => {
          const statusChange = vi.fn();
          const diag = runner.runDiagnostics(anonymous(), vaultKey, statusChange);
          await spawned();

          if (kind === 'an ERROR line') {
            out('ERROR (Rate Limit Exceeded)\n');
          } else {
            await vi.advanceTimersByTimeAsync(90_000);
          }
          mockProc.emit('close', null);
          const result = await diag;

          expect(result.connectionSuccess).toBe(false);
          expect(result.logs.some(l => l.includes(reason))).toBe(true);
          expect(statusChange).not.toHaveBeenCalled();
          expect(broadcasts('steam.auth.status')).toHaveLength(0);
          expect(broadcasts('steam.auth.failed')).toHaveLength(0);
        },
      );

      it('writes nothing when no password is stored', async () => {
        const diag = runner.runDiagnostics(noPassword(), vaultKey);
        await spawned();

        expect(write).not.toHaveBeenCalled();

        mockProc.emit('close', 0);
        await diag;
      });

      it('reports connectionSuccess false and the reason when the password is rejected, even with exit code 0 (AC-9)', async () => {
        const statusChange = vi.fn();
        const diag = runner.runDiagnostics(baseSettings(), vaultKey, statusChange);
        await spawned();

        out('ERROR (Invalid Password)\n');
        mockProc.emit('close', 0);
        const result = await diag;

        expect(result.connectionSuccess).toBe(false);
        expect(result.success).toBe(false);
        expect(result.logs.some(l => l.includes('Sign-in failed: STEAM_PASSWORD_REJECTED'))).toBe(
          true,
        );
        expect(statusChange).toHaveBeenCalledWith('UNAUTHENTICATED');
        expect(statusChange).not.toHaveBeenCalledWith('AUTHENTICATED');
        expect(broadcasts('steam.auth.failed')).toEqual([{ code: 'STEAM_PASSWORD_REJECTED' }]);
        expect(runner.isBusy()).toBe(false);
      });

      it('logs the reason for another ERROR line and broadcasts STEAM_LOGIN_FAILED (AC-12)', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        out('ERROR (Rate Limit Exceeded)\n');
        mockProc.emit('close', 0);
        const result = await diag;

        expect(result.connectionSuccess).toBe(false);
        expect(
          result.logs.some(l =>
            l.includes('Sign-in failed: STEAM_LOGIN_FAILED (Rate Limit Exceeded)'),
          ),
        ).toBe(true);
        expect(broadcasts('steam.auth.failed')).toEqual([
          { code: 'STEAM_LOGIN_FAILED', reason: 'Rate Limit Exceeded' },
        ]);
      });

      it('logs the did-not-finish reason after 90 seconds with no outcome (AC-10)', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        await vi.advanceTimersByTimeAsync(90_000);
        mockProc.emit('close', null);
        const result = await diag;

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(result.connectionSuccess).toBe(false);
        expect(result.logs.some(l => l.includes(NOT_FINISHED))).toBe(true);
        expect(broadcasts('steam.auth.failed')).toEqual([
          { code: 'STEAM_LOGIN_FAILED', reason: NOT_FINISHED },
        ]);
      });

      it('reports connectionSuccess false and the exit code when an account probe ends without signing in, even with exit code 0 (AC-10)', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        mockProc.emit('close', 0);
        const result = await diag;

        expect(result.connectionSuccess).toBe(false);
        expect(result.success).toBe(false);
        expect(
          result.logs.some(l => l.includes('SteamCMD ended without signing in (exit code 0)')),
        ).toBe(true);
        expect(broadcasts('steam.auth.failed')).toEqual([
          {
            code: 'STEAM_LOGIN_FAILED',
            reason: 'SteamCMD ended without signing in (exit code 0)',
          },
        ]);
      });

      it('does not treat an anonymous probe that ends with no sign-in line as a failed sign-in', async () => {
        const diag = runner.runDiagnostics(anonymous(), vaultKey);
        await spawned();

        expect(write).not.toHaveBeenCalled();

        mockProc.emit('close', 0);
        const result = await diag;

        expect(broadcasts('steam.auth.failed')).toHaveLength(0);
        expect(result.connectionSuccess).toBe(true);
      });

      it('stays busy after the 90 second probe timeout until the child closes (CR-5, SR-4)', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        await vi.advanceTimersByTimeAsync(90_000);

        expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
        expect(runner.isBusy()).toBe(true);

        mockProc.emit('close', null);
        await diag;
        expect(runner.isBusy()).toBe(false);
      });

      it('keeps the password out of the result logs, even when SteamCMD echoes it (AC-3)', async () => {
        const diag = runner.runDiagnostics(baseSettings(), vaultKey);
        await spawned();

        out(`echo ${PASSWORD}\n`);
        out('Logged in OK\n');
        mockProc.emit('close', 0);
        const result = await diag;

        expect(JSON.stringify(result)).not.toContain(PASSWORD);
        expect(JSON.stringify(vi.mocked(mockHub.broadcast).mock.calls)).not.toContain(PASSWORD);
        expect(result.logs.join('\n')).toContain('***');
      });
    });
  });
});
