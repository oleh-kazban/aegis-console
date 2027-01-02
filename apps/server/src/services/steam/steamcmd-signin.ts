import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';

import {
  STEAM_GUARD_TIMEOUT_SECONDS,
  type SteamChallengeType,
  type SteamSignInFailureCode,
} from '@aegis/api-contracts';
import { childProcessEnv } from '@aegis/platform';

import { ServiceError } from '../service-error';

import { spawnInConsole } from './steamcmd-console';
import { startSteamCmdLogTail } from './steamcmd-log-tail';

const OTP_PROMPT_REGEX = /(?:Enter your Steam Guard code|Steam Guard code|Two-factor code):/i;
const MOBILE_PUSH_REGEX = /Please confirm the login in the Steam Mobile app/i;
// In SteamCMD's log file `OK` is on its own `[YYYY-MM-DD HH:MM:SS] ` line; on stdout it follows the dots.
const SUCCESS_LOGIN_REGEX =
  /Logged in OK|(?:Waiting for user info|Logging in user .* to Steam .*?)\.\.\.\s*(?:\[[\d :-]+\] ?)?OK/i;
const INVALID_PASSWORD_REGEX = /Invalid Password/i;
const ERROR_LINE_REGEX = /(?:ERROR|FAILED) \(([^)\r\n]*)\)/;
const GUARD_CODE_REJECTED_REGEX = /That Steam Guard code was invalid\.|Two-factor code mismatch/i;
const FAILURE_TAIL_LENGTH = 400;
// Only these texts leave the driver as a reason: a bracket text is untrusted and can echo a secret.
const KNOWN_REASONS: ReadonlyMap<string, string> = new Map(
  [
    'Rate Limit Exceeded',
    'Account Disabled',
    'Account Logon Denied',
    'Invalid Login Auth Code',
    'Expired Login Auth Code',
    'Service Unavailable',
    'Timeout',
    'No Connection',
    'No cached credentials and @NoPromptForPassword is set',
  ].map(reason => [reason.toLowerCase(), reason]),
);
const UNKNOWN_REASON = 'SteamCMD reported a sign-in error';
// Room for a slow sign-in. A Steam Guard challenge restarts the clock with its own 90 s.
const DEFAULT_TIMEOUT_MS = 90_000;
const CHALLENGE_TIMEOUT_MS = STEAM_GUARD_TIMEOUT_SECONDS * 1000;
const NOT_FINISHED_REASON =
  'SteamCMD did not finish signing in. If a saved session exists, clear it and sign in again.';

export interface SignInResult {
  code: number | null;
  output: string;
  failure?: SteamSignInFailureCode;
  reason?: string;
}

export interface SignInOptions {
  binaryPath: string;
  /** Never contains the password; it goes to standard input right after spawn. */
  args: string[];
  cwd?: string;
  /** Given only when the password must be sent. Called once, right after spawn. */
  getPassword?: () => string | null;
  /** False for an anonymous probe, which may end without a sign-in. */
  accountSignIn: boolean;
  /** Receives redacted output lines. Lines that follow the password are added when the process ends. */
  logs: string[];
  /** Default 90 s; `extendTimeout` restarts it with 90 s. */
  overallTimeoutMs?: number;
  onSuccess: () => void;
  onChallenge: (type: SteamChallengeType) => void;
  onFailure: (code: SteamSignInFailureCode, reason?: string) => void;
}

export interface SignInRun {
  child: ChildProcess;
  done: Promise<SignInResult>;
  /** Replaces the overall timeout after a Steam Guard challenge. */
  extendTimeout: () => void;
}

function redact(text: string, secrets: readonly string[]): string {
  return secrets.reduce((acc, secret) => acc.split(secret).join('***'), text);
}

function detectChallenge(text: string): SteamChallengeType | null {
  if (OTP_PROMPT_REGEX.test(text)) return 'OTP_CODE';
  if (MOBILE_PUSH_REGEX.test(text)) return 'MOBILE_PUSH';
  return null;
}

function steamCmdEnv(binaryPath: string): NodeJS.ProcessEnv {
  const env = childProcessEnv();
  if (process.platform === 'linux') env.HOME = path.dirname(binaryPath);
  return env;
}

/** Sends SIGTERM to SteamCMD: the whole process group outside Windows, the child itself on Windows. */
export function killSteamCmd(child: ChildProcess): void {
  try {
    if (process.platform !== 'win32' && child.pid) {
      process.kill(-child.pid, 'SIGTERM');
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // The process or its group is already gone (ESRCH).
  }
}

let logStartFailure: ((reason: string) => void) | undefined;

/** The app passes its logger here, so every SteamCMD run logs why the process did not start. */
export function setSteamCmdStartLogger(log: (reason: string) => void): void {
  logStartFailure = log;
}

// The message only: a spawn error object also carries the arguments.
function logStartError(error: unknown): void {
  if (error instanceof Error) logStartFailure?.(error.message);
}

function startFailed(): ServiceError {
  return new ServiceError(409, 'STEAMCMD_START_FAILED', 'SteamCMD could not be started.');
}

/** Running SteamCMD process groups. Windows has none: its service wrapper ends the children. */
const runningGroups = new Set<number>();

/** Sends a signal to the group; false when the group is gone. */
function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * Ends every running SteamCMD and returns once they are gone. A systemd stop signals Aegis only
 * (`KillMode=process`), so nothing else would end them.
 */
export async function endSteamCmdProcesses(graceMs = 5_000): Promise<void> {
  if (process.platform === 'win32') return;
  let groups = [...runningGroups].filter(pid => signalGroup(pid, 'SIGTERM'));
  const waitForExit = async (ms: number) => {
    const deadline = Date.now() + ms;
    while (groups.length > 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100));
      groups = groups.filter(pid => signalGroup(pid, 0));
    }
  };
  await waitForExit(graceMs);
  for (const pid of groups) signalGroup(pid, 'SIGKILL');
  await waitForExit(2_000);
}

/**
 * Starts the SteamCMD process. Throws `STEAMCMD_START_FAILED` without the OS text, which goes to the
 * server log.
 */
export function startSteamCmd(binaryPath: string, args: string[], cwd?: string): ChildProcess {
  let child: ChildProcess;
  try {
    // Windows needs a console to see SteamCMD's output as it appears; Linux streams it over a pipe.
    const start = process.platform === 'win32' ? spawnInConsole : spawn;
    child = start(binaryPath, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd,
      // steamcmd.sh runs the real binary as a child; its own group lets killSteamCmd stop both.
      detached: process.platform !== 'win32',
      env: steamCmdEnv(binaryPath),
    });
  } catch (error) {
    logStartError(error);
    const failure = startFailed();
    failure.cause = error;
    throw failure;
  }
  // `spawn` reports some failures (EACCES, ENOENT) later, as an `error` event; only the pid is missing now.
  if (child.pid === undefined) {
    child.once('error', logStartError);
    throw startFailed();
  }
  const { pid } = child;
  // Never group 0: `kill(-0)` signals Aegis's own group.
  if (process.platform !== 'win32' && pid > 0) {
    runningGroups.add(pid);
    child.once('close', () => runningGroups.delete(pid));
  }
  return child;
}

/**
 * Starts SteamCMD: in a virtual console on Windows, over pipes elsewhere. When the caller gives
 * `getPassword`, the password is written to standard input once, right after spawn.
 */
export function runSteamCmdSignIn(options: SignInOptions): SignInRun {
  const { binaryPath, args, cwd, getPassword, logs, onSuccess, onChallenge, onFailure } = options;
  // Started before spawn so the start offset is the log size before this run writes anything.
  const logSink: { onText?: (text: string) => void } = {};
  const stopLogTail = startSteamCmdLogTail(binaryPath, text => logSink.onText?.(text));
  let child: ChildProcess;
  try {
    child = startSteamCmd(binaryPath, args, cwd);
  } catch (error) {
    stopLogTail();
    throw error;
  }
  // A write to an exited process fails here; the exit itself is reported by 'close'.
  child.stdin?.on('error', () => undefined);

  // The password and every Steam Guard code written to standard input.
  const secrets: string[] = [];
  let failureTail = '';
  let logTail = '';
  let stdoutAcc = '';
  let stderrAcc = '';
  let afterWriteOut = '';
  let afterWriteErr = '';
  let succeeded = false;
  let challenged = false;
  let closed = false;
  let failure: SteamSignInFailureCode | undefined;
  let failureReason: string | undefined;
  let overallTimer: NodeJS.Timeout | undefined;

  const killQuietly = () => killSteamCmd(child);

  const fail = (code: SteamSignInFailureCode, reason?: string) => {
    if (failure) return;
    failure = code;
    failureReason = reason;
    if (!closed) killQuietly();
    onFailure(code, reason);
  };

  // Output after the write is logged once the process ends, so a password split over chunks is redacted whole.
  const flushAfterWrite = () => {
    if (afterWriteOut) logs.push(`[STDOUT] ${redact(afterWriteOut, secrets).trimEnd()}`);
    if (afterWriteErr) logs.push(`[STDERR] ${redact(afterWriteErr, secrets).trimEnd()}`);
    afterWriteOut = '';
    afterWriteErr = '';
  };

  const armOverallTimer = (ms: number) => {
    clearTimeout(overallTimer);
    overallTimer = setTimeout(() => {
      // After a challenge the caller owns the expiry and its events.
      if (succeeded || failure || challenged) {
        killQuietly();
        return;
      }
      fail('STEAM_LOGIN_FAILED', NOT_FINISHED_REASON);
    }, ms);
  };
  armOverallTimer(options.overallTimeoutMs ?? DEFAULT_TIMEOUT_MS);

  const password = getPassword?.();
  if (password && child.stdin?.writable) {
    secrets.push(password);
    child.stdin.write(`${password}\n`);
  }
  const stdin = child.stdin;
  if (stdin) {
    // The challenge service writes the Steam Guard code straight to stdin; learn it here to redact it.
    const write = stdin.write as (...args: unknown[]) => boolean;
    const observed = function (this: typeof stdin, chunk: unknown, ...rest: unknown[]) {
      const code = String(chunk).trim();
      if (code && !secrets.includes(code)) secrets.push(code);
      return write.call(this, chunk, ...rest);
    };
    // Keeps the properties of a spied write, so callers that inspect it still see the original.
    stdin.write = Object.defineProperties(
      observed,
      Object.getOwnPropertyDescriptors(write),
    ) as typeof stdin.write;
  }

  // Runs on raw text so a failure line cut between two chunks is found; only the reason leaves, redacted.
  const handleFailureText = (text: string): boolean => {
    if (INVALID_PASSWORD_REGEX.test(text)) {
      fail('STEAM_PASSWORD_REJECTED');
      return true;
    }
    const rejectedCode = GUARD_CODE_REJECTED_REGEX.exec(text)?.[0];
    if (rejectedCode) {
      fail('STEAM_LOGIN_FAILED', rejectedCode);
      return true;
    }
    const reason = ERROR_LINE_REGEX.exec(text)?.[1];
    if (reason === undefined) return false;
    fail('STEAM_LOGIN_FAILED', KNOWN_REASONS.get(reason.trim().toLowerCase()) ?? UNKNOWN_REASON);
    return true;
  };

  // Stdout and the log file show the same lines; the flags make each event fire once, on the first source.
  const detect = (scan: string) => {
    if (failure) return;
    if (!succeeded && handleFailureText(scan)) return;

    if (!succeeded && SUCCESS_LOGIN_REGEX.test(scan)) {
      succeeded = true;
      onSuccess();
    }

    const challengeType = detectChallenge(scan);
    if (challengeType && !challenged) {
      challenged = true;
      onChallenge(challengeType);
    }
  };

  const handleStdout = (chunk: Buffer | string) => {
    const text = chunk.toString();
    stdoutAcc += text;
    if (secrets.length) {
      afterWriteOut += text;
    } else {
      logs.push(`[STDOUT] ${text.trimEnd()}`);
    }
    // The end of the earlier text joins the new chunk, so a line cut between two chunks is found.
    const scan = failureTail + text;
    failureTail = scan.slice(-FAILURE_TAIL_LENGTH);
    detect(scan);
  };

  // Log text is only scanned, never logged: stdout carries the same lines when the process ends.
  logSink.onText = text => {
    const scan = logTail + text;
    logTail = scan.slice(-FAILURE_TAIL_LENGTH);
    detect(scan);
  };

  child.stdout?.on('data', handleStdout);
  child.stderr?.on('data', (chunk: Buffer | string) => {
    const text = chunk.toString();
    stderrAcc += text;
    if (secrets.length) {
      afterWriteErr += text;
    } else {
      logs.push(`[STDERR] ${text.trimEnd()}`);
    }
  });

  const done = new Promise<SignInResult>((resolve, reject) => {
    const stop = () => {
      clearTimeout(overallTimer);
      stopLogTail();
      flushAfterWrite();
    };
    child.on('error', error => {
      stop();
      reject(error);
    });
    child.on('close', code => {
      closed = true;
      clearTimeout(overallTimer);
      stopLogTail();
      if (options.accountSignIn && !succeeded && !challenged) {
        fail(
          'STEAM_LOGIN_FAILED',
          `SteamCMD ended without signing in (exit code ${code ?? 'unknown'})`,
        );
      }
      flushAfterWrite();
      resolve({
        code,
        output: redact(`${stdoutAcc}\n${stderrAcc}`, secrets),
        failure,
        reason: failureReason,
      });
    });
  });

  return { child, done, extendTimeout: () => armOverallTimer(CHALLENGE_TIMEOUT_MS) };
}
