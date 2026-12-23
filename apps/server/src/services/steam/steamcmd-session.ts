import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';

import {
  STEAM_GUARD_TIMEOUT_SECONDS,
  type SteamChallengeType,
  type SteamSignInFailureCode,
} from '@aegis/api-contracts';

import { spawnInConsole } from './steamcmd-console';
import { startSteamCmdLogTail } from './steamcmd-log-tail';
import { killSteamCmd } from './steamcmd-signin';

const OTP_PROMPT_REGEX = /(?:Enter your Steam Guard code|Steam Guard code|Two-factor code):/i;
const MOBILE_PUSH_REGEX = /Please confirm the login in the Steam Mobile app/i;
const SUCCESS_LOGIN_REGEX =
  /Logged in OK|(?:Waiting for user info|Logging in user .* to Steam .*?)\.\.\.\s*(?:\[[\d :-]+\] ?)?OK/i;
const INVALID_PASSWORD_REGEX = /Invalid Password/i;
const ERROR_LINE_REGEX = /(?:ERROR|FAILED) \(([^)\r\n]*)\)/;
const GUARD_CODE_REJECTED_REGEX = /That Steam Guard code was invalid\.|Two-factor code mismatch/i;
const FAILURE_TAIL_LENGTH = 400;
const MAX_OUTPUT_CHARS = 256 * 1024;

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
const DEFAULT_LOGIN_TIMEOUT_MS = 90_000;
const CHALLENGE_TIMEOUT_MS = STEAM_GUARD_TIMEOUT_SECONDS * 1000;
const DEFAULT_STALL_TIMEOUT_MS = 5 * 60_000;

const AEGIS_SECRET_ENV_KEYS: ReadonlySet<string> = new Set([
  'STEAM_VAULT_KEY',
  'DSM_VAULT_KEY',
  'SESSION_SECRET',
  'DSM_ADMIN_PASSWORD',
]);

export interface SteamCmdSessionOptions {
  binaryPath: string;
  /** Full SteamCMD argument list (`+force_install_dir`, `+login`, commands, `+quit`). Never contains password. */
  args: string[];
  cwd?: string;
  getPassword?: () => string | null;
  accountSignIn: boolean;
  /** Secrets already on the command line (e.g. the branch password), redacted like the password. */
  secrets?: string[];
  /** Login-phase timeout (default 90s); disarmed once logged in. */
  loginTimeoutMs?: number;
  /** Post-login inactivity/stall timeout (default 5 min). Reset on every output line. */
  stallTimeoutMs?: number;
  /** Cooperative cancellation signal; kills the SteamCMD process cleanly when aborted. */
  signal?: AbortSignal;
  /** Invoked per redacted stdout/stderr line as it arrives (streaming progress parsing). */
  onLine?: (line: string) => void;
  onLoginSuccess?: () => void;
  onChallenge?: (type: SteamChallengeType) => void;
  onLoginFailure?: (code: SteamSignInFailureCode, reason?: string) => void;
}

export interface SteamCmdSessionResult {
  code: number | null;
  /** Bounded tail of redacted stdout+stderr output (at most 256 KiB). */
  output: string;
  cancelled: boolean;
  stalled: boolean;
  loginFailure?: SteamSignInFailureCode;
  loginFailureReason?: string;
}

export interface SteamCmdSessionRun {
  child: ChildProcess;
  done: Promise<SteamCmdSessionResult>;
  extendLoginTimeout: () => void;
}

function redact(text: string, secrets: readonly string[]): string {
  return secrets.reduce((acc, secret) => acc.split(secret).join('***'), text);
}

function steamCmdEnv(binaryPath: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (AEGIS_SECRET_ENV_KEYS.has(key.toUpperCase())) delete env[key];
  }
  if (process.platform === 'linux') env.HOME = path.dirname(binaryPath);
  return env;
}

function detectChallenge(text: string): SteamChallengeType | null {
  if (OTP_PROMPT_REGEX.test(text)) return 'OTP_CODE';
  if (MOBILE_PUSH_REGEX.test(text)) return 'MOBILE_PUSH';
  return null;
}

function appendBounded(current: string, addition: string): string {
  const combined = current + addition;
  return combined.length > MAX_OUTPUT_CHARS
    ? combined.slice(combined.length - MAX_OUTPUT_CHARS)
    : combined;
}

/**
 * Generalized single-session SteamCMD runner for long-running operations (mod downloads,
 * batch updates, server updates/verify, `app_info_print`).
 *
 * Preserves Windows `node-pty` virtual console, Linux detached process groups, `console_log.txt`
 * tailing, Steam Guard challenges, and stdin secret redaction, while adding:
 * - Two-phase timeout (90 s login -> 5 min stall/inactivity reset on output)
 * - Streaming `onLine` callback for live progress parsing
 * - Bounded output tail buffer (prevents unbounded RAM growth)
 * - `AbortSignal` cancellation
 */
export function runSteamCmdSession(options: SteamCmdSessionOptions): SteamCmdSessionRun {
  const {
    binaryPath,
    args,
    cwd,
    getPassword,
    accountSignIn,
    signal,
    onLine,
    onLoginSuccess,
    onChallenge,
    onLoginFailure,
  } = options;

  const loginTimeoutMs = options.loginTimeoutMs ?? DEFAULT_LOGIN_TIMEOUT_MS;
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;

  const logSink: { onText?: (text: string) => void } = {};
  const stopLogTail = startSteamCmdLogTail(binaryPath, text => logSink.onText?.(text));

  let child: ChildProcess;
  try {
    const start = process.platform === 'win32' ? spawnInConsole : spawn;
    child = start(binaryPath, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd,
      detached: process.platform !== 'win32',
      env: steamCmdEnv(binaryPath),
    });
  } catch (error) {
    stopLogTail();
    throw error;
  }

  child.stdin?.on('error', () => undefined);

  const secrets: string[] = [...(options.secrets ?? [])];
  let failureTail = '';
  let logTail = '';
  let lineBuffer = '';
  let outputTail = '';
  let loggedIn = !accountSignIn;
  let challenged = false;
  let closed = false;
  let cancelled = false;
  let stalled = false;
  let loginFailure: SteamSignInFailureCode | undefined;
  let loginFailureReason: string | undefined;
  let loginTimer: NodeJS.Timeout | undefined;
  let stallTimer: NodeJS.Timeout | undefined;

  const clearTimers = () => {
    clearTimeout(loginTimer);
    clearTimeout(stallTimer);
  };

  const resetStallTimer = (ms = stallTimeoutMs) => {
    if (!loggedIn || closed) return;
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      if (closed) return;
      stalled = true;
      killSteamCmd(child);
    }, ms);
  };

  const failLogin = (code: SteamSignInFailureCode, reason?: string) => {
    if (loginFailure) return;
    loginFailure = code;
    loginFailureReason = reason;
    if (!closed) killSteamCmd(child);
    onLoginFailure?.(code, reason);
  };

  const armLoginTimer = (ms: number) => {
    clearTimeout(loginTimer);
    if (loggedIn) return;
    loginTimer = setTimeout(() => {
      if (loggedIn || loginFailure || challenged) {
        if (!loggedIn) killSteamCmd(child);
        return;
      }
      failLogin(
        'STEAM_LOGIN_FAILED',
        'SteamCMD did not finish signing in. If a saved session exists, clear it and sign in again.',
      );
    }, ms);
  };

  if (accountSignIn) {
    armLoginTimer(loginTimeoutMs);
  } else {
    resetStallTimer(loginTimeoutMs);
  }

  const onAbort = () => {
    if (closed) return;
    cancelled = true;
    killSteamCmd(child);
  };

  if (signal?.aborted) {
    onAbort();
  } else {
    signal?.addEventListener('abort', onAbort, { once: true });
  }

  const password = getPassword?.();
  if (password && child.stdin?.writable) {
    secrets.push(password);
    child.stdin.write(`${password}\n`);
  }

  const stdin = child.stdin;
  if (stdin) {
    const write = stdin.write as (...writeArgs: unknown[]) => boolean;
    const observed = function (this: typeof stdin, chunk: unknown, ...rest: unknown[]) {
      const code = String(chunk).trim();
      if (code && !secrets.includes(code)) secrets.push(code);
      return write.call(this, chunk, ...rest);
    };
    stdin.write = Object.defineProperties(
      observed,
      Object.getOwnPropertyDescriptors(write),
    ) as typeof stdin.write;
  }

  const handleLoginFailureText = (text: string): boolean => {
    if (INVALID_PASSWORD_REGEX.test(text)) {
      failLogin('STEAM_PASSWORD_REJECTED');
      return true;
    }
    const rejectedCode = GUARD_CODE_REJECTED_REGEX.exec(text)?.[0];
    if (rejectedCode) {
      failLogin('STEAM_LOGIN_FAILED', rejectedCode);
      return true;
    }
    const reason = ERROR_LINE_REGEX.exec(text)?.[1];
    if (reason === undefined) return false;
    failLogin(
      'STEAM_LOGIN_FAILED',
      KNOWN_REASONS.get(reason.trim().toLowerCase()) ?? UNKNOWN_REASON,
    );
    return true;
  };

  const detectLoginEvents = (scan: string) => {
    if (loginFailure || loggedIn) return;
    if (handleLoginFailureText(scan)) return;

    if (SUCCESS_LOGIN_REGEX.test(scan)) {
      loggedIn = true;
      clearTimeout(loginTimer);
      resetStallTimer();
      onLoginSuccess?.();
      return;
    }

    const challengeType = detectChallenge(scan);
    if (challengeType && !challenged) {
      challenged = true;
      armLoginTimer(CHALLENGE_TIMEOUT_MS);
      onChallenge?.(challengeType);
    }
  };

  const emitLines = (chunkText: string) => {
    lineBuffer += chunkText;
    // A lone \r ends a line too; a trailing \r stays buffered so a \r\n split across chunks is one break.
    const parts = lineBuffer.split(/\r\n|\r(?!$)|\n/);
    lineBuffer = parts.pop() ?? '';
    for (const part of parts) {
      const safe = redact(part, secrets);
      if (safe.length > 0) {
        onLine?.(safe);
      }
    }
  };

  const handleStreamData = (chunk: Buffer | string) => {
    const text = chunk.toString();
    outputTail = appendBounded(outputTail, redact(text, secrets));
    resetStallTimer();

    if (!loggedIn) {
      const scan = failureTail + text;
      failureTail = scan.slice(-FAILURE_TAIL_LENGTH);
      detectLoginEvents(scan);
    }
    emitLines(text);
  };

  logSink.onText = text => {
    resetStallTimer();
    if (!loggedIn) {
      const scan = logTail + text;
      logTail = scan.slice(-FAILURE_TAIL_LENGTH);
      detectLoginEvents(scan);
    }
  };

  child.stdout?.on('data', handleStreamData);
  child.stderr?.on('data', handleStreamData);

  const done = new Promise<SteamCmdSessionResult>((resolve, reject) => {
    const cleanup = () => {
      clearTimers();
      stopLogTail();
      signal?.removeEventListener('abort', onAbort);
    };

    child.on('error', error => {
      cleanup();
      reject(error);
    });

    child.on('close', code => {
      closed = true;
      cleanup();
      if (lineBuffer.trim().length > 0) {
        onLine?.(redact(lineBuffer.replace(/\r$/, ''), secrets));
        lineBuffer = '';
      }
      if (accountSignIn && !loggedIn && !challenged && !cancelled && !loginFailure) {
        failLogin(
          'STEAM_LOGIN_FAILED',
          `SteamCMD ended without signing in (exit code ${code ?? 'unknown'})`,
        );
      }
      resolve({
        code,
        output: redact(outputTail, secrets),
        cancelled,
        stalled,
        loginFailure,
        loginFailureReason,
      });
    });
  });

  return {
    child,
    done,
    extendLoginTimeout: () => armLoginTimer(CHALLENGE_TIMEOUT_MS),
  };
}
