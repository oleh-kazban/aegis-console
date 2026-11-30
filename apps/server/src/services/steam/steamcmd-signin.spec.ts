import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runSteamCmdSignIn } from './steamcmd-signin';

interface FakeChild extends EventEmitter {
  stdin: EventEmitter & { write: ReturnType<typeof vi.fn>; writable: boolean };
  stdout: EventEmitter;
  stderr: EventEmitter;
  kill: ReturnType<typeof vi.fn>;
}

function createFakeChild(): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdin = Object.assign(new EventEmitter(), { write: vi.fn(), writable: true });
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = vi.fn().mockReturnValue(true);
  return child;
}

const mockSpawn = vi.fn();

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

  function start(extra: { getPassword?: () => string | null; accountSignIn?: boolean } = {}) {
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
      out('Waiting for confirmation in your Steam Mobile App...');
      expect(onChallenge).toHaveBeenCalledWith('MOBILE_PUSH');
    });
  });

  describe('overall time limit (AC-10)', () => {
    it('kills the process and reports STEAM_LOGIN_FAILED with the did-not-finish reason after 30 seconds', async () => {
      start();

      await vi.advanceTimersByTimeAsync(29_999);
      expect(onFailure).not.toHaveBeenCalled();
      expect(fake.kill).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(fake.kill).toHaveBeenCalledWith('SIGTERM');
      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', NOT_FINISHED);
    });

    it('also applies without a password', async () => {
      start({ getPassword: undefined });
      await vi.advanceTimersByTimeAsync(30_000);

      expect(onFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', NOT_FINISHED);
    });

    it('still reports the failure when kill throws', async () => {
      fake.kill.mockImplementation(() => {
        throw new Error('already dead');
      });
      start();

      await vi.advanceTimersByTimeAsync(30_000);

      expect(onFailure).toHaveBeenCalledTimes(1);
    });

    it('kills quietly with no failure when it expires after success', async () => {
      start();
      out('Logged in OK\n');

      await vi.advanceTimersByTimeAsync(30_000);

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
      await vi.advanceTimersByTimeAsync(30_000);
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

    it('redacts the password in the reason', () => {
      start();
      out(`ERROR (bad ${PASSWORD} value)\n`);

      const reason = onFailure.mock.calls[0]?.[1] as string;
      expect(reason).toBe('bad *** value');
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
      await vi.advanceTimersByTimeAsync(30_000);
      fake.emit('close', null);

      const result = await done;
      expect(result.failure).toBe('STEAM_LOGIN_FAILED');
      expect(result.reason).toBe(NOT_FINISHED);
    });
  });
});
