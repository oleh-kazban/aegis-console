import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { killSteamCmd, runSteamCmdSignIn, setSteamCmdStartLogger } from './steamcmd-signin';

interface FakeChild extends EventEmitter {
  stdin: EventEmitter & { write: ReturnType<typeof vi.fn>; writable: boolean };
  stdout: EventEmitter;
  stderr: EventEmitter;
  kill: ReturnType<typeof vi.fn>;
  pid?: number;
}

function createFakeChild(): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdin = Object.assign(new EventEmitter(), { write: vi.fn(), writable: true });
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = vi.fn().mockReturnValue(true);
  // A started process has a pid; 0 keeps killSteamCmd on child.kill, never a real process group.
  child.pid = 0;
  return child;
}

const mockSpawn = vi.fn();

// Windows starts SteamCMD in a console; the same fake process stands in for it.
vi.mock('./steamcmd-console', async () => ({
  spawnInConsole: (await import('node:child_process')).spawn,
}));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    spawn: (...args: unknown[]) => mockSpawn(...args),
  };
});

const PASSWORD = 'hunter2-Secret';

describe('runSteamCmdSignIn (apps/server/src/services/steam/steamcmd-signin)', () => {
  let fake: FakeChild;
  let logs: string[];
  let getPassword: ReturnType<typeof vi.fn<() => string | null>>;
  let onSuccess: ReturnType<typeof vi.fn>;
  let onChallenge: ReturnType<typeof vi.fn>;
  let onFailure: ReturnType<typeof vi.fn>;

  function start(
    extra: { getPassword?: () => string | null; accountSignIn?: boolean; binaryPath?: string } = {},
  ) {
    return runSteamCmdSignIn({
      binaryPath: 'steamcmd',
      args: ['+login', 'operator', '+quit'],
      cwd: 'work-dir',
      getPassword,
      accountSignIn: true,
      logs,
      onSuccess,
      onChallenge,
      onFailure,
      ...extra,
    });
  }

  const out = (text: string) => fake.stdout.emit('data', Buffer.from(text));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    fake = createFakeChild();
    mockSpawn.mockReturnValue(fake);
    logs = [];
    getPassword = vi.fn<() => string | null>().mockReturnValue(PASSWORD);
    onSuccess = vi.fn();
    onChallenge = vi.fn();
    onFailure = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const NOT_FINISHED =
    'SteamCMD did not finish signing in. If a saved session exists, clear it and sign in again.';

  describe('spawn', () => {
    it('spawns the binary once with the given args and cwd and returns the child', () => {
      const { child } = start();

      expect(mockSpawn).toHaveBeenCalledTimes(1);
      expect(mockSpawn).toHaveBeenCalledWith(
        'steamcmd',
        ['+login', 'operator', '+quit'],
        expect.objectContaining({ cwd: 'work-dir' }),
      );
      expect(child).toBe(fake);
    });
  });

  describe('start failure', () => {
    it('throws STEAMCMD_START_FAILED with the OS error only as the cause, and reports nothing', () => {
      const osError = new Error('Cannot create process, error code: 216');
      mockSpawn.mockImplementationOnce(() => {
        throw osError;
      });

      expect(() => start()).toThrow(
        expect.objectContaining({
          statusCode: 409,
          errorCode: 'STEAMCMD_START_FAILED',
          message: 'SteamCMD could not be started.',
          cause: osError,
        }),
      );
      expect(getPassword).not.toHaveBeenCalled();
      expect(onFailure).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('start failure log', () => {
    const logged = vi.fn();

    beforeEach(() => setSteamCmdStartLogger(logged));
    afterEach(() => setSteamCmdStartLogger(() => undefined));

    const thrownByStart = (): unknown => {
      try {
        start();
      } catch (error) {
        return error;
      }
      throw new Error('start did not throw');
    };

    it('fails a child without a pid and logs the message of the error that follows', () => {
      fake.pid = undefined;

      const thrown = thrownByStart();
      fake.emit('error', new Error('spawn C:/secret/steamcmd EACCES'));

      expect(thrown).toMatchObject({
        statusCode: 409,
        errorCode: 'STEAMCMD_START_FAILED',
        message: 'SteamCMD could not be started.',
      });
      expect((thrown as Error).cause).toBeUndefined();
      expect(logged).toHaveBeenCalledExactlyOnceWith('spawn C:/secret/steamcmd EACCES');
      expect(getPassword).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('logs only the message of a synchronous throw', () => {
      mockSpawn.mockImplementationOnce(() => {
        throw Object.assign(new Error('error code: 216'), { spawnargs: [PASSWORD] });
      });

      thrownByStart();

      expect(logged).toHaveBeenCalledExactlyOnceWith('error code: 216');
    });

    it('logs nothing when the thrown value is not an Error', () => {
      mockSpawn.mockImplementationOnce(() => {
        throw 'boom';
      });

      expect(thrownByStart()).toMatchObject({ errorCode: 'STEAMCMD_START_FAILED' });
      expect(logged).not.toHaveBeenCalled();
    });
  });

  describe('process group on non-Windows', () => {
    it('spawns SteamCMD in its own process group and signals the whole group on timeout', async () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'linux' });
      const killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);
      Object.assign(fake, { pid: 4321 });
      try {
        start();
        await vi.advanceTimersByTimeAsync(90_000);

        expect(mockSpawn).toHaveBeenCalledWith(
          'steamcmd',
          ['+login', 'operator', '+quit'],
          expect.objectContaining({ detached: true }),
        );
        expect(killSpy).toHaveBeenCalledWith(-4321, 'SIGTERM');
      } finally {
        killSpy.mockRestore();
        Object.defineProperty(process, 'platform', { value: originalPlatform });
      }
    });
  });

  describe('process group kill by platform (AC-3)', () => {
    const originalPlatform = process.platform;
    let killSpy: ReturnType<typeof vi.spyOn>;

    const setPlatform = (value: NodeJS.Platform) =>
      Object.defineProperty(process, 'platform', { value });

    beforeEach(() => {
      killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);
      Object.assign(fake, { pid: 4321 });
    });

    afterEach(() => {
      killSpy.mockRestore();
      setPlatform(originalPlatform);
    });

    it('signals the whole group on a sign-in failure on non-Windows', () => {
      setPlatform('linux');
      start();

      out('ERROR (Invalid Password)\n');

      expect(killSpy).toHaveBeenCalledWith(-4321, 'SIGTERM');
      expect(fake.kill).not.toHaveBeenCalled();
      expect(onFailure).toHaveBeenCalledWith('STEAM_PASSWORD_REJECTED', undefined);
    });

    it('signals the whole group when the timer expires after success on non-Windows', async () => {
      setPlatform('darwin');
      start();
      out('Logged in OK\n');

      await vi.advanceTimersByTimeAsync(90_000);

      expect(killSpy).toHaveBeenCalledWith(-4321, 'SIGTERM');
      expect(fake.kill).not.toHaveBeenCalled();
    });

    it('still reports the failure when the group is already gone on non-Windows', async () => {
      setPlatform('linux');
      killSpy.mockImplementation(() => {
        throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
      });
      start();

      await vi.advanceTimersByTimeAsync(90_000);

      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', NOT_FINISHED);
    });

    it('falls back to the child when it has no pid on non-Windows', async () => {
      setPlatform('linux');
      start();
      Object.assign(fake, { pid: undefined });

      await vi.advanceTimersByTimeAsync(90_000);

      expect(killSpy).not.toHaveBeenCalled();
      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
    });

    it('spawns without a process group and kills the child itself on Windows', async () => {
      setPlatform('win32');
      start();

      await vi.advanceTimersByTimeAsync(90_000);

      expect(mockSpawn).toHaveBeenCalledWith(
        'steamcmd',
        ['+login', 'operator', '+quit'],
        expect.objectContaining({ detached: false, windowsHide: true }),
      );
      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(killSpy).not.toHaveBeenCalled();
    });
  });

  describe('SteamCMD home folder (AC-6)', () => {
    const originalPlatform = process.platform;
    const BINARY = path.join(os.tmpdir(), 'steamcmd', 'steamcmd.sh');
    const spawnOptions = () => mockSpawn.mock.calls[0]?.[2] as { env?: NodeJS.ProcessEnv };

    afterEach(() => {
      vi.unstubAllEnvs();
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });

    it('runs SteamCMD with HOME set to the binary folder on linux and keeps the rest of the environment', () => {
      Object.defineProperty(process, 'platform', { value: 'linux' });
      vi.stubEnv('AEGIS_TEST_KEPT', 'kept');

      start({ binaryPath: BINARY });

      expect(spawnOptions().env?.HOME).toBe(path.dirname(BINARY));
      expect(spawnOptions().env?.AEGIS_TEST_KEPT).toBe('kept');
    });

    it.each(['darwin', 'win32'] as const)(
      'passes the environment with HOME unchanged on %s',
      platform => {
        Object.defineProperty(process, 'platform', { value: platform });
        vi.stubEnv('HOME', 'operator-home');
        vi.stubEnv('AEGIS_TEST_KEPT', 'kept');

        start({ binaryPath: BINARY });

        expect(spawnOptions().env?.HOME).toBe('operator-home');
        expect(spawnOptions().env?.AEGIS_TEST_KEPT).toBe('kept');
      },
    );
  });

  describe('Aegis secrets kept out of the SteamCMD environment (AC-7)', () => {
    const originalPlatform = process.platform;
    const spawnEnv = () => (mockSpawn.mock.calls[0]?.[2] as { env?: NodeJS.ProcessEnv }).env;

    beforeEach(() => {
      vi.stubEnv('STEAM_VAULT_KEY', 'fake-steam-vault-key');
      vi.stubEnv('DSM_VAULT_KEY', 'fake-dsm-vault-key');
      vi.stubEnv('SESSION_SECRET', 'fake-session-secret');
      vi.stubEnv('DSM_ADMIN_PASSWORD', 'fake-admin-password');
      vi.stubEnv('AEGIS_TEST_KEPT', 'kept');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });

    it.each(['linux', 'win32', 'darwin'] as const)(
      'removes every Aegis secret from the child environment on %s',
      platform => {
        Object.defineProperty(process, 'platform', { value: platform });

        start();

        expect(spawnEnv()).not.toHaveProperty('STEAM_VAULT_KEY');
        expect(spawnEnv()).not.toHaveProperty('DSM_VAULT_KEY');
        expect(spawnEnv()).not.toHaveProperty('SESSION_SECRET');
        expect(spawnEnv()).not.toHaveProperty('DSM_ADMIN_PASSWORD');
      },
    );

    it.each(['linux', 'win32', 'darwin'] as const)(
      'keeps the other variables in the child environment on %s',
      platform => {
        Object.defineProperty(process, 'platform', { value: platform });

        start();

        expect(spawnEnv()?.AEGIS_TEST_KEPT).toBe('kept');
      },
    );

    it.each(['linux', 'win32'] as const)(
      'removes lower-case and mixed-case secrets from the child environment on %s',
      platform => {
        Object.defineProperty(process, 'platform', { value: platform });
        const serverEnv = process.env;
        // A plain object keeps names case-sensitive on any host, as on Linux.
        process.env = {
          ...serverEnv,
          steam_vault_key: 'fake-lower-vault-key',
          Session_Secret: 'fake-mixed-session-secret',
        };
        try {
          start();
        } finally {
          process.env = serverEnv;
        }

        expect(spawnEnv()).not.toHaveProperty('steam_vault_key');
        expect(spawnEnv()).not.toHaveProperty('Session_Secret');
      },
    );

    it.each(['linux', 'win32'] as const)(
      'keeps a mixed-case non-secret variable with its name and value on %s',
      platform => {
        Object.defineProperty(process, 'platform', { value: platform });
        vi.stubEnv('Aegis_Test_Kept', 'mixed-kept');

        start();

        expect(spawnEnv()?.Aegis_Test_Kept).toBe('mixed-kept');
      },
    );

    it('leaves the secrets in the server environment', () => {
      start();

      expect(process.env.STEAM_VAULT_KEY).toBe('fake-steam-vault-key');
      expect(process.env.DSM_VAULT_KEY).toBe('fake-dsm-vault-key');
      expect(process.env.SESSION_SECRET).toBe('fake-session-secret');
      expect(process.env.DSM_ADMIN_PASSWORD).toBe('fake-admin-password');
    });
  });

  describe('killSteamCmd (AC-3)', () => {
    const originalPlatform = process.platform;
    let killSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);
      Object.assign(fake, { pid: 77 });
    });

    afterEach(() => {
      killSpy.mockRestore();
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });

    it('signals the negative pid on non-Windows', () => {
      Object.defineProperty(process, 'platform', { value: 'linux' });

      killSteamCmd(fake as unknown as ChildProcess);

      expect(killSpy).toHaveBeenCalledWith(-77, 'SIGTERM');
      expect(fake.kill).not.toHaveBeenCalled();
    });

    it('signals the child on Windows and swallows an error from an exited child', () => {
      Object.defineProperty(process, 'platform', { value: 'win32' });
      fake.kill.mockImplementation(() => {
        throw new Error('already exited');
      });

      expect(() => killSteamCmd(fake as unknown as ChildProcess)).not.toThrow();
      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(killSpy).not.toHaveBeenCalled();
    });
  });

  describe('password written at spawn (AC-2)', () => {
    it('writes the password and one line break exactly once right after spawn', () => {
      start();

      expect(getPassword).toHaveBeenCalledTimes(1);
      expect(fake.stdin.write).toHaveBeenCalledTimes(1);
      expect(fake.stdin.write).toHaveBeenCalledWith(`${PASSWORD}\n`);
    });

    it('does not write again when later output looks like a prompt', () => {
      start();
      out('Cached credentials not found.\npassword: ');
      out('\npassword: ');

      expect(fake.stdin.write).toHaveBeenCalledTimes(1);
      expect(getPassword).toHaveBeenCalledTimes(1);
    });

    it('writes nothing and never decrypts when no getPassword is given', () => {
      start({ getPassword: undefined });
      out('password: ');

      expect(getPassword).not.toHaveBeenCalled();
      expect(fake.stdin.write).not.toHaveBeenCalled();
    });

    it.each([null, ''])('writes nothing and reports nothing when getPassword returns %j', value => {
      getPassword.mockReturnValue(value);
      start();

      expect(fake.stdin.write).not.toHaveBeenCalled();
      expect(onFailure).not.toHaveBeenCalled();
    });

    it('does not write when stdin is not writable', () => {
      fake.stdin.writable = false;
      start();

      expect(fake.stdin.write).not.toHaveBeenCalled();
    });

    it('signs in from a cached session without writing to stdin', () => {
      start({ getPassword: undefined });
      out('Logging in user operator...\nWaiting for user info...OK\n');
      fake.emit('close', 0);

      expect(onSuccess).toHaveBeenCalled();
      expect(fake.stdin.write).not.toHaveBeenCalled();
    });

    it('calls onSuccess on "Logged in OK" after the write', () => {
      start();
      out('Logged in OK\n');

      expect(onSuccess).toHaveBeenCalled();
      expect(onFailure).not.toHaveBeenCalled();
    });

    it('reports a Steam Guard challenge through onChallenge', () => {
      start();
      out('Enter your Steam Guard code: ');
      expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
    });

    it('reports a mobile confirmation challenge as MOBILE_PUSH', () => {
      start();
      out('Please confirm the login in the Steam Mobile app on your phone.');
      expect(onChallenge).toHaveBeenCalledWith('MOBILE_PUSH');
    });
  });

  describe('Steam Guard prompt written only to console_log.txt on Windows', () => {
    const originalPlatform = process.platform;
    let dir: string;

    beforeEach(() => {
      vi.useRealTimers();
      Object.defineProperty(process, 'platform', { value: 'win32' });
      dir = mkdtempSync(path.join(os.tmpdir(), 'aegis-steamcmd-'));
      mkdirSync(path.join(dir, 'logs'));
      // The log is appended across runs; an older run's text is already there at spawn.
      writeFileSync(
        path.join(dir, 'logs', 'console_log.txt'),
        '[2026-12-08 23:00:00] Steam Console Client (c) Valve Corporation - version 1794537082\n',
      );
    });

    afterEach(() => {
      fake.emit('close', null);
      Object.defineProperty(process, 'platform', { value: originalPlatform });
      rmSync(dir, { recursive: true, force: true });
    });

    it('raises the OTP_CODE challenge within 2 seconds of the prompt appearing in the log', async () => {
      start({ binaryPath: path.join(dir, 'steamcmd.exe') });
      out(
        "Steam Console Client (c) Valve Corporation - version 1794537082\r\n-- type 'quit' to exit --\r\n",
      );

      appendFileSync(
        path.join(dir, 'logs', 'console_log.txt'),
        "[2026-12-08 23:24:01] Logging in user 'operator' [U:1:0] to Steam Public...\n" +
          '[2026-12-08 23:24:02] This computer has not been authenticated for your account using Steam Guard.\n' +
          '[2026-12-08 23:24:02] Please check your email for the message from Steam, and enter the Steam Guard\n' +
          '[2026-12-08 23:24:02]  code from that message.\n' +
          '[2026-12-08 23:24:02] Steam Guard code:',
      );

      await vi.waitFor(() => expect(onChallenge).toHaveBeenCalledWith('OTP_CODE'), {
        timeout: 2_000,
        interval: 50,
      });
      expect(onFailure).not.toHaveBeenCalled();
    });
  });

  describe('detection from SteamCMD console_log.txt (AC-1, AC-3 to AC-5)', () => {
    const originalPlatform = process.platform;
    const OLD_RUN =
      '[2026-12-08 23:00:00] Steam Guard code:\n[2026-12-08 23:00:01] ERROR (Invalid Password)\n';
    let dir: string;
    let logFile: string;

    const startInDir = (extra: { getPassword?: () => string | null } = {}) =>
      start({ binaryPath: path.join(dir, 'steamcmd.exe'), ...extra });
    const log = (text: string) => appendFileSync(logFile, text);
    const poll = () => vi.advanceTimersByTimeAsync(200);

    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: 'win32' });
      dir = mkdtempSync(path.join(os.tmpdir(), 'aegis-steamcmd-'));
      logFile = path.join(dir, 'logs', 'console_log.txt');
      mkdirSync(path.join(dir, 'logs'));
      writeFileSync(logFile, OLD_RUN);
    });

    afterEach(() => {
      fake.emit('close', null);
      Object.defineProperty(process, 'platform', { value: originalPlatform });
      rmSync(dir, { recursive: true, force: true });
    });

    describe('challenge', () => {
      it('raises OTP_CODE for "Steam Guard code:" seen only in the log, and extendTimeout then restarts the 90 s limit', async () => {
        const { extendTimeout } = startInDir();
        log('[2026-12-08 23:24:02] Steam Guard code:');
        await poll();
        expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
        await vi.advanceTimersByTimeAsync(60_000);
        extendTimeout();

        await vi.advanceTimersByTimeAsync(60_000);

        expect(onFailure).not.toHaveBeenCalled();
        expect(fake.kill).not.toHaveBeenCalled();
      });

      it('raises OTP_CODE for the mobile authenticator prompt "Two-factor code:" in the log', async () => {
        startInDir();
        log(
          '[2026-12-08 23:24:02] Enter the current code from your Steam Guard Mobile Authenticator app\n' +
            '[2026-12-08 23:24:02] Two-factor code:',
        );
        await poll();

        expect(onChallenge).toHaveBeenCalledTimes(1);
        expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
      });

      it('raises OTP_CODE for "Two-factor code:" on stdout', () => {
        startInDir();
        out('Two-factor code:');

        expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
      });

      it('finds a prompt cut between two log reads', async () => {
        startInDir();
        log('[2026-12-08 23:24:02] Steam Guard co');
        await poll();
        expect(onChallenge).not.toHaveBeenCalled();

        log('de:');
        await poll();

        expect(onChallenge).toHaveBeenCalledTimes(1);
        expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
      });

      it('fires once when stdout shows the prompt first and the log shows it later', async () => {
        startInDir();
        out('Steam Guard code:');
        log('[2026-12-08 23:24:02] Steam Guard code:');
        await poll();

        expect(onChallenge).toHaveBeenCalledTimes(1);
      });

      it('fires once when the log shows the prompt first and stdout shows it at exit', async () => {
        startInDir();
        log('[2026-12-08 23:24:02] Steam Guard code:');
        await poll();
        out('Steam Guard code:');

        expect(onChallenge).toHaveBeenCalledTimes(1);
      });
    });

    describe('success', () => {
      it('signs in on "Logging in user ... to Steam Public..." followed by "OK" on its own log line', async () => {
        startInDir();
        log(
          "[2026-12-08 23:24:01] Logging in user 'operator' [U:1:0] to Steam Public...\n" +
            '[2026-12-08 23:24:03] OK\n',
        );
        await poll();

        expect(onSuccess).toHaveBeenCalledTimes(1);
        expect(onFailure).not.toHaveBeenCalled();
      });

      it('signs in on "Waiting for user info..." followed by "OK" on its own log line', async () => {
        startInDir();
        log('[2026-12-08 23:24:03] Waiting for user info...\n[2026-12-08 23:24:03] OK\n');
        await poll();

        expect(onSuccess).toHaveBeenCalledTimes(1);
      });

      it('does not sign in on "Logging in user ..." before its OK arrives', async () => {
        startInDir();
        log("[2026-12-08 23:24:01] Logging in user 'operator' [U:1:0] to Steam Public...");
        await poll();

        expect(onSuccess).not.toHaveBeenCalled();
      });

      it('signs in when the OK line arrives in a later log read', async () => {
        startInDir();
        log("[2026-12-08 23:24:01] Logging in user 'operator' [U:1:0] to Steam Public...");
        await poll();
        log('\n[2026-12-08 23:24:03] OK\n');
        await poll();

        expect(onSuccess).toHaveBeenCalledTimes(1);
      });

      it('signs in once when the log and then stdout show the success', async () => {
        startInDir();
        log('[2026-12-08 23:24:03] Waiting for user info...\n[2026-12-08 23:24:03] OK\n');
        await poll();
        out('Waiting for user info...OK\n');
        fake.emit('close', 0);

        expect(onSuccess).toHaveBeenCalledTimes(1);
        expect(onFailure).not.toHaveBeenCalled();
      });

      it('signs in once when stdout and then the log show the success', async () => {
        startInDir();
        out('Logged in OK\n');
        log('[2026-12-08 23:24:03] Waiting for user info...\n[2026-12-08 23:24:03] OK\n');
        await poll();

        expect(onSuccess).toHaveBeenCalledTimes(1);
      });
    });

    describe('failure', () => {
      it('reports STEAM_PASSWORD_REJECTED and kills on "ERROR (Invalid Password)" in the log', async () => {
        startInDir();
        log('[2026-12-08 23:24:02] ERROR (Invalid Password)\n');
        await poll();

        expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure).toHaveBeenCalledWith('STEAM_PASSWORD_REJECTED', undefined);
      });

      it('reports STEAM_LOGIN_FAILED with the bracket text on a "FAILED (...)" log line', async () => {
        startInDir();
        log(
          '[2026-12-08 23:24:02] FAILED (No cached credentials and @NoPromptForPassword is set)\n',
        );
        await poll();

        expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
        expect(onFailure).toHaveBeenCalledWith(
          'STEAM_LOGIN_FAILED',
          'No cached credentials and @NoPromptForPassword is set',
        );
      });

      it('reports STEAM_LOGIN_FAILED on a "FAILED (...)" line on stdout', () => {
        startInDir();
        out('FAILED (Rate Limit Exceeded)\n');

        expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', 'Rate Limit Exceeded');
      });

      it.each(['That Steam Guard code was invalid.', 'Two-factor code mismatch'])(
        'ends the sign-in after a challenge with STEAM_LOGIN_FAILED and the reason "%s"',
        async line => {
          startInDir();
          log('[2026-12-08 23:24:02] Steam Guard code:');
          await poll();
          log(`\n[2026-12-08 23:24:30] ${line}\n`);
          await poll();

          expect(onChallenge).toHaveBeenCalledTimes(1);
          expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
          expect(onFailure).toHaveBeenCalledTimes(1);
          expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', line);
        },
      );

      it('reports a rejected code on stdout too', () => {
        startInDir();
        out('Two-factor code mismatch\n');

        expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', 'Two-factor code mismatch');
      });

      it('masks the password in a failure reason read from the log', async () => {
        startInDir();
        log(`[2026-12-08 23:24:02] ERROR (bad ${PASSWORD} value)\n`);
        await poll();

        expect(onFailure).toHaveBeenCalledWith(
          'STEAM_LOGIN_FAILED',
          'SteamCMD reported a sign-in error',
        );
        expect(JSON.stringify(onFailure.mock.calls)).not.toContain(PASSWORD);
      });

      it('reports once when the log and then stdout show the failure', async () => {
        const { done } = startInDir();
        log('[2026-12-08 23:24:02] ERROR (Rate Limit Exceeded)\n');
        await poll();
        out('ERROR (Rate Limit Exceeded)\n');
        fake.emit('close', null);
        await done;

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(fake.kill).toHaveBeenCalledTimes(1);
      });

      it('reports once when stdout and then the log show the failure', async () => {
        startInDir();
        out('ERROR (Invalid Password)\n');
        log('[2026-12-08 23:24:02] ERROR (Invalid Password)\n');
        await poll();

        expect(onFailure).toHaveBeenCalledTimes(1);
      });

      it('ignores a failure line in the log after success', async () => {
        startInDir();
        out('Logged in OK\n');
        log('[2026-12-08 23:24:09] ERROR (Failed to shut down)\n');
        await poll();

        expect(onFailure).not.toHaveBeenCalled();
        expect(fake.kill).not.toHaveBeenCalled();
      });
    });

    describe('log reading', () => {
      it('replays nothing written to the log by earlier runs', async () => {
        startInDir();
        await vi.advanceTimersByTimeAsync(2_000);

        expect(onChallenge).not.toHaveBeenCalled();
        expect(onFailure).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
      });

      it('keeps log text out of the run logs and the result output', async () => {
        const { done } = startInDir();
        log(`[2026-12-08 23:24:02] Log-only line with ${PASSWORD}\n`);
        await poll();
        fake.emit('close', 0);

        const result = await done;
        expect(logs.join('\n')).not.toContain('Log-only line');
        expect(logs.join('\n')).not.toContain(PASSWORD);
        expect(result.output).not.toContain('Log-only line');
      });

      it('falls back to stdout when the log file does not exist', () => {
        rmSync(path.join(dir, 'logs'), { recursive: true, force: true });
        startInDir();
        out('Steam Guard code:');

        expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
      });

      it('reads a log file that appears after the start', async () => {
        rmSync(path.join(dir, 'logs'), { recursive: true, force: true });
        startInDir();
        await poll();
        mkdirSync(path.join(dir, 'logs'));
        writeFileSync(logFile, '[2026-12-08 23:24:02] Steam Guard code:');
        await poll();

        expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
      });

      it('stops reading the log and leaves no timer once the process closed', async () => {
        startInDir();
        fake.emit('close', 0);
        expect(vi.getTimerCount()).toBe(0);

        log('[2026-12-08 23:24:02] Steam Guard code:');
        await vi.advanceTimersByTimeAsync(2_000);

        expect(onChallenge).not.toHaveBeenCalled();
      });

      it('stops reading the log and leaves no timer after a process error', async () => {
        const { done } = startInDir();
        const rejection = expect(done).rejects.toThrow('spawn EACCES');
        fake.emit('error', new Error('spawn EACCES'));
        await rejection;
        expect(vi.getTimerCount()).toBe(0);

        log('[2026-12-08 23:24:02] Steam Guard code:');
        await vi.advanceTimersByTimeAsync(2_000);

        expect(onChallenge).not.toHaveBeenCalled();
      });

      it('reads <binary dir>/Steam/logs/console_log.txt on linux', async () => {
        Object.defineProperty(process, 'platform', { value: 'linux' });
        const killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);
        const linuxLog = path.join(dir, 'Steam', 'logs', 'console_log.txt');
        mkdirSync(path.dirname(linuxLog), { recursive: true });
        writeFileSync(linuxLog, OLD_RUN);
        try {
          startInDir();
          appendFileSync(linuxLog, '[2026-12-08 23:24:02] Steam Guard code:');
          await poll();

          expect(onChallenge).toHaveBeenCalledTimes(1);
          expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
        } finally {
          killSpy.mockRestore();
        }
      });
    });
  });

  describe('overall time limit (AC-10)', () => {
    it('still signs in when a phone approval arrives after 60 seconds of silence', async () => {
      start();
      out("Logging in user 'tester' [U:1:0] to Steam Public...");
      await vi.advanceTimersByTimeAsync(60_000);
      out('OK\n');

      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onFailure).not.toHaveBeenCalled();
    });

    it('kills the process and reports STEAM_LOGIN_FAILED with the did-not-finish reason after 90 seconds', async () => {
      start();

      await vi.advanceTimersByTimeAsync(89_999);
      expect(onFailure).not.toHaveBeenCalled();
      expect(fake.kill).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', NOT_FINISHED);
    });

    it('also applies without a password', async () => {
      start({ getPassword: undefined });
      await vi.advanceTimersByTimeAsync(90_000);

      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', NOT_FINISHED);
    });

    it('still reports the failure when kill throws', async () => {
      fake.kill.mockImplementation(() => {
        throw new Error('already dead');
      });
      start();

      await vi.advanceTimersByTimeAsync(90_000);

      expect(onFailure).toHaveBeenCalledTimes(1);
    });

    it('kills quietly with no failure when it expires after success', async () => {
      start();
      out('Logged in OK\n');

      await vi.advanceTimersByTimeAsync(90_000);

      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(onFailure).not.toHaveBeenCalled();
    });

    it('is replaced by 90 seconds after extendTimeout and then kills quietly with no failure', async () => {
      const { extendTimeout } = start();
      out('Enter your Steam Guard code: ');
      extendTimeout();

      await vi.advanceTimersByTimeAsync(89_999);
      expect(fake.kill).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(onFailure).not.toHaveBeenCalled();
    });

    it('does not fire after the process closed', async () => {
      start();
      out('Logged in OK\n');
      fake.emit('close', 0);
      await vi.advanceTimersByTimeAsync(120_000);

      expect(onFailure).not.toHaveBeenCalled();
      expect(fake.kill).not.toHaveBeenCalled();
    });
  });

  describe('process ended without signing in (AC-10)', () => {
    it('reports STEAM_LOGIN_FAILED with the exit code when an account sign-in closes with no outcome', () => {
      start();
      fake.emit('close', 0);

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith(
        'STEAM_LOGIN_FAILED',
        'SteamCMD ended without signing in (exit code 0)',
      );
    });

    it('reports a non-zero exit code', () => {
      start();
      fake.emit('close', 7);

      expect(onFailure).toHaveBeenCalledWith(
        'STEAM_LOGIN_FAILED',
        'SteamCMD ended without signing in (exit code 7)',
      );
    });

    it('reports "unknown" when the exit code is null', () => {
      start();
      fake.emit('close', null);

      expect(onFailure).toHaveBeenCalledWith(
        'STEAM_LOGIN_FAILED',
        'SteamCMD ended without signing in (exit code unknown)',
      );
    });

    it('carries the failure and reason on the result', async () => {
      const { done } = start();
      fake.emit('close', 3);

      const result = await done;
      expect(result.failure).toBe('STEAM_LOGIN_FAILED');
      expect(result.reason).toBe('SteamCMD ended without signing in (exit code 3)');
    });

    it('does not report it for an anonymous sign-in', () => {
      start({ getPassword: undefined, accountSignIn: false });
      fake.emit('close', 0);

      expect(onFailure).not.toHaveBeenCalled();
    });

    it('does not report it after a success', () => {
      start();
      out('Logged in OK\n');
      fake.emit('close', 0);

      expect(onFailure).not.toHaveBeenCalled();
    });

    it('does not report it twice after a failure line', () => {
      start();
      out('ERROR (Rate Limit Exceeded)\n');
      fake.emit('close', null);

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', 'Rate Limit Exceeded');
    });

    it('does not report it after the overall timeout failure', async () => {
      start();
      await vi.advanceTimersByTimeAsync(90_000);
      fake.emit('close', null);

      expect(onFailure).toHaveBeenCalledTimes(1);
    });

    it('leaves abort and expiry to report their own events when the process closes after a Steam Guard challenge', () => {
      start();
      out('Enter your Steam Guard code: ');
      fake.emit('close', 0);

      expect(onFailure).not.toHaveBeenCalled();
    });
  });

  describe('rejected password (AC-9)', () => {
    it('kills the process and reports STEAM_PASSWORD_REJECTED on "Invalid Password"', () => {
      start();
      out('FAILED login with result code Invalid Password\nERROR (Invalid Password)\n');

      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure.mock.calls[0]?.[0]).toBe('STEAM_PASSWORD_REJECTED');
      expect(onFailure.mock.calls[0]?.[1]).toBeUndefined();
    });

    it('checks "Invalid Password" before the generic ERROR rule', () => {
      start();
      out('ERROR (Invalid Password)\n');

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure.mock.calls[0]?.[0]).toBe('STEAM_PASSWORD_REJECTED');
    });

    it('matches "Invalid Password" case-insensitively', () => {
      start();
      out('login failed: invalid password');

      expect(onFailure.mock.calls[0]?.[0]).toBe('STEAM_PASSWORD_REJECTED');
    });

    it('reports a failure once, even after kill, a second error line and the close event', async () => {
      start();
      out('ERROR (Invalid Password)\n');
      out('ERROR (Something else)\n');
      fake.emit('close', null);
      await vi.advanceTimersByTimeAsync(60_000);

      expect(onFailure).toHaveBeenCalledTimes(1);
    });

    it('still reports the failure when kill throws', () => {
      fake.kill.mockImplementation(() => {
        throw new Error('already dead');
      });
      start();
      out('ERROR (Invalid Password)\n');

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure.mock.calls[0]?.[0]).toBe('STEAM_PASSWORD_REJECTED');
    });

    it('detects "Invalid Password" split across two chunks', () => {
      start();
      out('ERROR (Invalid Pass');
      expect(onFailure).not.toHaveBeenCalled();
      out('word)\n');

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure.mock.calls[0]?.[0]).toBe('STEAM_PASSWORD_REJECTED');
    });

    it('still reports STEAM_PASSWORD_REJECTED when the stored password is "Password"', async () => {
      getPassword.mockReturnValue('Password');
      const { done } = start();
      out('ERROR (Invalid Password)\n');
      fake.emit('close', null);

      const result = await done;

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure.mock.calls[0]?.[0]).toBe('STEAM_PASSWORD_REJECTED');
      expect(result.output).not.toContain('Password');
      expect(logs.join('\n')).not.toContain('Password');
    });
  });

  describe('other sign-in errors (AC-12)', () => {
    it('kills the process and reports STEAM_LOGIN_FAILED with only the text inside the brackets', () => {
      start();
      out('Logging in user operator to Steam Public...\nERROR (Rate Limit Exceeded)\n');

      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', 'Rate Limit Exceeded');
    });

    it('does not put the user name in the reason', () => {
      start();
      out('Logging in user operator to Steam Public...ERROR (Account Disabled)\n');

      const reason = onFailure.mock.calls[0]?.[1] as string;
      expect(reason).toBe('Account Disabled');
      expect(reason).not.toContain('operator');
    });

    it('keeps the password out of the reason', () => {
      start();
      out(`ERROR (bad ${PASSWORD} value)\n`);

      const reason = onFailure.mock.calls[0]?.[1] as string;
      expect(reason).toBe('SteamCMD reported a sign-in error');
      expect(reason).not.toContain(PASSWORD);
    });

    it('detects an ERROR line split across two chunks and reports the whole reason', () => {
      start();
      out('ERROR (Rate Lim');
      out('it Exceeded)\n');

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', 'Rate Limit Exceeded');
    });

    it('does not report a failure for an ERROR line that arrives after success was seen', () => {
      start();
      out('Logged in OK\n');
      out('ERROR (Failed to shut down)\n');

      expect(onFailure).not.toHaveBeenCalled();
      expect(fake.kill).not.toHaveBeenCalled();
    });

    it('does not report a failure for output without an ERROR line', () => {
      start();
      out('Logging in user operator...\nSome warning text\n');

      expect(onFailure).not.toHaveBeenCalled();
      expect(fake.kill).not.toHaveBeenCalled();
    });
  });

  describe('redaction (AC-3)', () => {
    it('replaces the password in logs and in the output of the result', async () => {
      const { done } = start();
      out(`echo of ${PASSWORD} here\n`);
      fake.stderr.emit('data', Buffer.from(`stderr ${PASSWORD}\n`));
      fake.emit('close', 0);

      const result = await done;

      expect(logs.length).toBeGreaterThan(0);
      expect(logs.join('\n')).not.toContain(PASSWORD);
      expect(logs.join('\n')).toContain('***');
      expect(result.output).not.toContain(PASSWORD);
      expect(result.output).toContain('echo of *** here');
      expect(result.output).toContain('stderr ***');
    });

    it('redacts every occurrence, including regex characters in the password', async () => {
      getPassword.mockReturnValue('a.b*c(d)+[e]');
      const { done } = start();
      out('x a.b*c(d)+[e] y a.b*c(d)+[e] z\n');
      fake.emit('close', 0);

      const result = await done;
      expect(result.output).toContain('x *** y *** z');
      expect(logs.join('\n')).not.toContain('a.b*c(d)+[e]');
    });

    it('redacts a password split over two chunks in the final output', async () => {
      const { done } = start();
      out('value hunter2-');
      out('Secret end\n');
      fake.emit('close', 0);

      const result = await done;
      expect(result.output).not.toContain(PASSWORD);
      expect(result.output).toContain('value *** end');
    });

    it('never leaves the secret, or its first fragment, in a log line (split across chunks)', async () => {
      const { done } = start();
      out('echo hunter2-');
      out('Secret end\n');
      fake.emit('close', 0);
      await done;

      expect(logs.join('\n')).not.toContain(PASSWORD);
      expect(logs.join('').replace(/\[STDOUT\] /g, '')).not.toContain(PASSWORD);
      expect(logs.some(line => line.includes('hunter2-'))).toBe(false);
    });

    it('keeps ordinary output readable', async () => {
      const { done } = start({ getPassword: undefined });
      out('Cached credentials not found.\n');
      fake.emit('close', 0);

      const result = await done;
      expect(result.output).toContain('Cached credentials not found.');
      expect(logs.join('\n')).toContain('Cached credentials not found.');
    });

    it('logs stderr text from before any secret as [STDERR] right away', () => {
      start({ getPassword: undefined });
      fake.stderr.emit('data', Buffer.from('warning: no tty\n'));

      expect(logs).toContain('[STDERR] warning: no tty');
    });

    it('redacts stderr text that contains the secret', async () => {
      const { done } = start();
      fake.stderr.emit('data', Buffer.from(`echo ${PASSWORD}\n`));
      fake.emit('close', 0);
      await done;

      expect(logs.join('\n')).not.toContain(PASSWORD);
      expect(logs.join('\n')).toContain('[STDERR] echo ***');
    });
  });

  describe('standard input errors (CR-1, SR-1)', () => {
    it('does not throw when stdin emits an error after the password was written', () => {
      start();

      expect(() => fake.stdin.emit('error', new Error('write EPIPE'))).not.toThrow();
    });

    it('does not throw when stdin emits an error and nothing was written', () => {
      start({ getPassword: undefined });

      expect(() => fake.stdin.emit('error', new Error('write EPIPE'))).not.toThrow();
    });
  });

  describe('process error', () => {
    it('rejects done with the error and clears the timers so no failure is reported later', async () => {
      const { done } = start();
      const error = new Error('spawn ENOENT');
      const rejection = expect(done).rejects.toBe(error);

      fake.emit('error', error);
      await rejection;
      await vi.advanceTimersByTimeAsync(120_000);

      expect(onFailure).not.toHaveBeenCalled();
      expect(fake.kill).not.toHaveBeenCalled();
    });
  });

  describe('result', () => {
    it('resolves with the exit code and no failure on a clean close after success', async () => {
      const { done } = start();
      out('Logged in OK\n');
      fake.emit('close', 0);

      const result = await done;
      expect(result.code).toBe(0);
      expect(result.failure).toBeUndefined();
    });

    it('resolves with the exit code of a non-zero close', async () => {
      const { done } = start({ getPassword: undefined, accountSignIn: false });
      fake.emit('close', 5);

      expect((await done).code).toBe(5);
    });

    it('carries the failure code on the result', async () => {
      const { done } = start();
      out('ERROR (Invalid Password)\n');
      fake.emit('close', 0);

      expect((await done).failure).toBe('STEAM_PASSWORD_REJECTED');
    });

    it('carries the failure code and reason on the result for STEAM_LOGIN_FAILED', async () => {
      const { done } = start();
      out('ERROR (Rate Limit Exceeded)\n');
      fake.emit('close', null);

      const result = await done;
      expect(result.code).toBeNull();
      expect(result.failure).toBe('STEAM_LOGIN_FAILED');
      expect(result.reason).toBe('Rate Limit Exceeded');
    });

    it('carries the overall timeout failure on the result', async () => {
      const { done } = start();
      await vi.advanceTimersByTimeAsync(90_000);
      fake.emit('close', null);

      const result = await done;
      expect(result.failure).toBe('STEAM_LOGIN_FAILED');
      expect(result.reason).toBe(NOT_FINISHED);
    });
  });
});
