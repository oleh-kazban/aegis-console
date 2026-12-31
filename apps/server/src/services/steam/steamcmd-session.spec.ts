import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STEAM_GUARD_TIMEOUT_SECONDS } from '@aegis/api-contracts';

import { runSteamCmdSession, type SteamCmdSessionOptions } from './steamcmd-session';
import { setSteamCmdStartLogger } from './steamcmd-signin';

const mockSpawn = vi.hoisted(() => vi.fn());
const logTail = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));

// Windows starts SteamCMD in a console; the same fake process stands in for it.
vi.mock('./steamcmd-console', async () => ({
  spawnInConsole: (await import('node:child_process')).spawn,
}));
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: mockSpawn,
}));
vi.mock('./steamcmd-log-tail', () => ({ startSteamCmdLogTail: logTail.start }));

// Invented values, not real credentials.

const PASSWORD = 'pw-Secret-91';
const OTP = '7K4X2';
const LOGIN_MS = 90_000;
const STALL_MS = 5 * 60_000;
const CHALLENGE_MS = STEAM_GUARD_TIMEOUT_SECONDS * 1000;

function start(options: Partial<SteamCmdSessionOptions> = {}) {
  const child = Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), { write: vi.fn(), writable: true }),
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: vi.fn(),
    // A started process has a pid; 0 keeps killSteamCmd on child.kill, never a real process group.
    pid: 0 as number | undefined,
  });
  mockSpawn.mockReturnValue(child);
  const lines: string[] = [];
  const onLoginFailure = vi.fn();
  const run = runSteamCmdSession({
    binaryPath: 'steamcmd',
    args: [],
    accountSignIn: true,
    onLine: line => lines.push(line),
    onLoginFailure,
    ...options,
  });
  const out = (text: string) => child.stdout.emit('data', Buffer.from(text));
  const logText = (text: string) => logTail.start.mock.calls.at(-1)?.[1](text);
  return { child, lines, onLoginFailure, run, out, logText };
}

describe('runSteamCmdSession', () => {
  beforeEach(() => {
    mockSpawn.mockReset();
    logTail.start.mockReset();
    logTail.stop.mockReset();
    logTail.start.mockReturnValue(logTail.stop);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('line splitting', () => {
    const SUCCESS = 'Success. Downloaded item 1 to "x" (5 bytes) ';

    it('ends a line at a lone carriage return', () => {
      const { out, lines } = start();

      out('Downloading item 1 ...');
      out(`\r${SUCCESS}\r\n`);

      expect(lines).toEqual(['Downloading item 1 ...', SUCCESS]);
    });

    it('does not emit an empty line or lose text when \\r and \\n are split across chunks', () => {
      const { out, lines } = start();

      out('Downloading item 1 ...\r');
      out(`\n${SUCCESS}\r\n`);

      expect(lines).toEqual(['Downloading item 1 ...', SUCCESS]);
    });

    it('ends the line at a trailing \\r when more text arrives in the next chunk', () => {
      const { out, lines } = start();

      out('first\r');
      out('second\n');

      expect(lines).toEqual(['first', 'second']);
    });

    it('treats \\r\\r\\n as one line end and drops the empty piece', () => {
      const { out, lines } = start();

      out('a\r\r\nb\n');

      expect(lines).toEqual(['a', 'b']);
    });

    it('drops empty pieces between consecutive line breaks', () => {
      const { out, lines } = start();

      out('a\n\n\r\nb\n');

      expect(lines).toEqual(['a', 'b']);
    });

    it('redacts a secret in a piece that follows a lone \\r', () => {
      const branchPw = 'beta-pw-42';
      const { out, lines } = start({ accountSignIn: false, secrets: [branchPw] });

      out(`ok\r-betapassword ${branchPw}\n`);

      expect(lines).toEqual(['ok', '-betapassword ***']);
    });

    it('strips a trailing lone \\r from the line flushed at close', async () => {
      const { child, out, lines, run } = start();

      out('last piece\r');
      child.emit('close', 0);
      await run.done;

      expect(lines).toEqual(['last piece']);
    });

    it('emits a trailing piece after a lone carriage return when the process closes', async () => {
      const { child, out, lines, run } = start();

      out('Downloading item 1 ...\rSuccess. Downloaded item 1 to "x"');
      child.emit('close', 0);
      await run.done;

      expect(lines).toEqual(['Downloading item 1 ...', 'Success. Downloaded item 1 to "x"']);
    });
  });

  describe('timeouts', () => {
    it('fails the login and kills the process after 90 s without any output', async () => {
      const { child, run, onLoginFailure } = start();

      vi.advanceTimersByTime(LOGIN_MS - 1);
      expect(child.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      child.emit('close', null);
      const result = await run.done;

      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(result.loginFailure).toBe('STEAM_LOGIN_FAILED');
      expect(onLoginFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', expect.any(String));
      expect(result.stalled).toBe(false);
    });

    it('does not apply the 5 min stall limit before login output arrives', () => {
      const { child } = start({ loginTimeoutMs: 10 * 60_000 });

      vi.advanceTimersByTime(STALL_MS + 1000);

      expect(child.kill).not.toHaveBeenCalled();
    });

    it('ends as stalled and kills the process after 5 min of silence once logged in', async () => {
      const { child, run, out } = start();
      out('Logged in OK\n');

      vi.advanceTimersByTime(STALL_MS - 1);
      expect(child.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      child.emit('close', null);
      const result = await run.done;

      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(result.stalled).toBe(true);
      expect(result.loginFailure).toBeUndefined();
    });

    it('disarms the 90 s login timer once logged in', () => {
      const { child, out } = start();
      out('Logged in OK\n');

      vi.advanceTimersByTime(LOGIN_MS + 1000);

      expect(child.kill).not.toHaveBeenCalled();
    });

    it('resets the stall timer on every output chunk', () => {
      const { child, out } = start();
      out('Logged in OK\n');

      vi.advanceTimersByTime(STALL_MS - 1000);
      out('Update state (0x61) downloading, progress: 10\n');
      vi.advanceTimersByTime(STALL_MS - 1000);
      expect(child.kill).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(child.kill).toHaveBeenCalledTimes(1);
    });

    it('honours custom login and stall timeouts', () => {
      const first = start({ loginTimeoutMs: 1000 });
      vi.advanceTimersByTime(1000);
      expect(first.child.kill).toHaveBeenCalledTimes(1);

      const second = start({ stallTimeoutMs: 2000 });
      second.out('Logged in OK\n');
      vi.advanceTimersByTime(2000);
      expect(second.child.kill).toHaveBeenCalledTimes(1);
    });

    it('kills an anonymous run after 90 s without output and reports it as stalled', async () => {
      const { child, run } = start({ accountSignIn: false });

      vi.advanceTimersByTime(LOGIN_MS - 1);
      expect(child.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      child.emit('close', null);
      const result = await run.done;

      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(result.stalled).toBe(true);
    });

    it('applies the 5 min stall timer to an anonymous run after first output and resets it on output', () => {
      const { child, out } = start({ accountSignIn: false });
      out('Loading Steam API...OK\n');

      vi.advanceTimersByTime(LOGIN_MS + 1000);
      expect(child.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(STALL_MS - LOGIN_MS - 2000);
      out('Update state (0x61) downloading, progress: 10\n');
      vi.advanceTimersByTime(STALL_MS - 1);
      expect(child.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(child.kill).toHaveBeenCalledTimes(1);
    });
  });

  describe('login failures', () => {
    it('maps "Invalid Password" to STEAM_PASSWORD_REJECTED', async () => {
      const { child, run, out, onLoginFailure } = start();
      out('FAILED login with result code Invalid Password\n');
      child.emit('close', 5);
      const result = await run.done;

      expect(result.loginFailure).toBe('STEAM_PASSWORD_REJECTED');
      expect(onLoginFailure).toHaveBeenCalledWith('STEAM_PASSWORD_REJECTED', undefined);
      expect(child.kill).toHaveBeenCalled();
    });

    it.each([
      ['ERROR (Rate Limit Exceeded)', 'Rate Limit Exceeded'],
      ['FAILED (Account Logon Denied)', 'Account Logon Denied'],
      ['ERROR (something unknown)', 'SteamCMD reported a sign-in error'],
      ['That Steam Guard code was invalid.', 'That Steam Guard code was invalid.'],
    ])('maps "%s" to STEAM_LOGIN_FAILED with a reason', async (line, reason) => {
      const { child, run, out } = start();
      out(`${line}\n`);
      child.emit('close', 5);
      const result = await run.done;

      expect(result.loginFailure).toBe('STEAM_LOGIN_FAILED');
      expect(result.loginFailureReason).toBe(reason);
    });

    it('reports STEAM_LOGIN_FAILED when the process exits without signing in', async () => {
      const { child, run } = start();
      child.emit('close', 7);
      const result = await run.done;

      expect(result.loginFailure).toBe('STEAM_LOGIN_FAILED');
      expect(result.loginFailureReason).toContain('7');
    });

    it('does not report a login failure for an ERROR line after login succeeded', async () => {
      const { child, run, out } = start();
      out('Logged in OK\n');
      out('ERROR (Timeout)\n');
      child.emit('close', 0);
      const result = await run.done;

      expect(result.loginFailure).toBeUndefined();
    });
  });

  describe('secret redaction', () => {
    it('never shows the stdin password or OTP in onLine callbacks or the returned output', async () => {
      const { child, lines, run, out } = start({ getPassword: () => PASSWORD });
      out('Steam Guard code:');
      child.stdin.write(`${OTP}\n`);
      out(`echo ${PASSWORD} and ${OTP}\nsecond ${PASSWORD}\n`);
      child.emit('close', 0);
      const result = await run.done;

      for (const text of [lines.join('\n'), result.output]) {
        expect(text).not.toContain(PASSWORD);
        expect(text).not.toContain(OTP);
        expect(text).toContain('***');
      }
    });

    it('redacts a command-line secret from onLine callbacks and the returned output', async () => {
      const branchPw = 'beta-pw-77';
      const { child, lines, run, out } = start({ accountSignIn: false, secrets: [branchPw] });
      out(`Command: -betapassword ${branchPw}\nagain ${branchPw}\n`);
      child.emit('close', 0);
      const result = await run.done;

      for (const text of [lines.join('\n'), result.output]) {
        expect(text).not.toContain(branchPw);
        expect(text).toContain('***');
      }
    });

    it('redacts a secret in the trailing line that has no newline', async () => {
      const { child, lines, run, out } = start({ getPassword: () => PASSWORD });
      out(`tail ${PASSWORD}`);
      child.emit('close', 0);
      await run.done;

      expect(lines).toEqual(['tail ***']);
    });
  });

  describe('output bounds', () => {
    it('keeps only the last 256 KiB of output', async () => {
      const { child, run, out } = start({ accountSignIn: false });
      const cap = 256 * 1024;
      out(`HEAD${'a'.repeat(cap)}`);
      out(`${'b'.repeat(1000)}TAIL`);
      child.emit('close', 0);
      const result = await run.done;

      expect(result.output).toHaveLength(cap);
      expect(result.output.endsWith('TAIL')).toBe(true);
      expect(result.output).not.toContain('HEAD');
    });

    it('returns small output untruncated', async () => {
      const { child, run, out } = start({ accountSignIn: false });
      out('hello\n');
      child.emit('close', 0);

      expect((await run.done).output).toBe('hello\n');
    });
  });

  describe('start failure', () => {
    it('fails a child without a pid, stops the log tail and logs the error that follows', () => {
      const logged = vi.fn();
      setSteamCmdStartLogger(logged);
      const child = Object.assign(new EventEmitter(), { pid: undefined });
      mockSpawn.mockReturnValue(child);

      expect(() =>
        runSteamCmdSession({ binaryPath: 'missing', args: [], accountSignIn: true }),
      ).toThrow(
        expect.objectContaining({
          statusCode: 409,
          errorCode: 'STEAMCMD_START_FAILED',
          message: 'SteamCMD could not be started.',
        }),
      );
      child.emit('error', new Error('spawn ENOENT'));

      expect(logged).toHaveBeenCalledExactlyOnceWith('spawn ENOENT');
      expect(logTail.stop).toHaveBeenCalledTimes(1);
      setSteamCmdStartLogger(() => undefined);
    });

    it('stops the console log tail and throws STEAMCMD_START_FAILED when the process cannot be started', () => {
      mockSpawn.mockImplementation(() => {
        throw new Error('spawn ENOENT');
      });

      expect(() =>
        runSteamCmdSession({ binaryPath: 'missing', args: [], accountSignIn: true }),
      ).toThrow(
        expect.objectContaining({
          statusCode: 409,
          errorCode: 'STEAMCMD_START_FAILED',
          message: 'SteamCMD could not be started.',
        }),
      );
      expect(logTail.stop).toHaveBeenCalledTimes(1);
    });

    it('rejects the result and stops the log tail when the child reports an error', async () => {
      const { child, run } = start();

      child.emit('error', new Error('EPERM'));

      await expect(run.done).rejects.toThrow('EPERM');
      expect(logTail.stop).toHaveBeenCalledTimes(1);
    });
  });

  describe('Steam Guard timeout', () => {
    it('kills the process without a sign-in failure when the challenge goes unanswered', async () => {
      const onChallenge = vi.fn();
      const { child, run, out, onLoginFailure } = start({ onChallenge });
      out('Steam Guard code:');

      vi.advanceTimersByTime(CHALLENGE_MS - 1);
      expect(child.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      child.emit('close', null);
      const result = await run.done;

      expect(onChallenge).toHaveBeenCalledWith('OTP_CODE');
      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(result.loginFailure).toBeUndefined();
      expect(onLoginFailure).not.toHaveBeenCalled();
    });

    it('moves the sign-in deadline to the challenge window when it is extended', async () => {
      const { child, run, onLoginFailure } = start();

      vi.advanceTimersByTime(LOGIN_MS - 1000);
      run.extendLoginTimeout();
      vi.advanceTimersByTime(CHALLENGE_MS - 1);
      expect(child.kill).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(onLoginFailure).toHaveBeenCalledWith('STEAM_LOGIN_FAILED', expect.any(String));
      child.emit('close', null);
      expect((await run.done).loginFailure).toBe('STEAM_LOGIN_FAILED');
    });
  });

  describe('console log tail', () => {
    it('detects a successful sign-in written only to the console log', () => {
      const onLoginSuccess = vi.fn();
      const { child, logText } = start({ onLoginSuccess });

      logText('Logged in OK\n');
      vi.advanceTimersByTime(LOGIN_MS + 1000);

      expect(onLoginSuccess).toHaveBeenCalledTimes(1);
      expect(child.kill).not.toHaveBeenCalled();
    });

    it('detects a rejected password written only to the console log', async () => {
      const { child, run, logText, onLoginFailure } = start();

      logText('FAILED login with result code Invalid Password\n');
      child.emit('close', 5);
      const result = await run.done;

      expect(result.loginFailure).toBe('STEAM_PASSWORD_REJECTED');
      expect(onLoginFailure).toHaveBeenCalledWith('STEAM_PASSWORD_REJECTED', undefined);
    });

    it('matches a failure message split across two log chunks', async () => {
      const { child, run, logText } = start();

      logText('FAILED login with result code Invalid Pass');
      logText('word\n');
      child.emit('close', 5);

      expect((await run.done).loginFailure).toBe('STEAM_PASSWORD_REJECTED');
    });

    it('counts log text as activity for the stall timer once logged in', () => {
      const { child, out, logText } = start();
      out('Logged in OK\n');

      vi.advanceTimersByTime(STALL_MS - 1000);
      logText('still working\n');
      vi.advanceTimersByTime(STALL_MS - 1000);
      expect(child.kill).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(child.kill).toHaveBeenCalledTimes(1);
    });
  });

  describe('cancellation', () => {
    it('kills the process and reports cancelled when the signal aborts', async () => {
      const controller = new AbortController();
      const { child, run } = start({ accountSignIn: false, signal: controller.signal });

      controller.abort();
      child.emit('close', null);
      const result = await run.done;

      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(result.cancelled).toBe(true);
    });

    it('kills the process at once when the signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();

      const { child, run } = start({ accountSignIn: false, signal: controller.signal });
      child.emit('close', null);
      const result = await run.done;

      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(result.cancelled).toBe(true);
    });
  });
});
