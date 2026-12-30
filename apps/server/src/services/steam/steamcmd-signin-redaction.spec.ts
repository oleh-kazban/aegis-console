import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runSteamCmdSignIn } from './steamcmd-signin';

const mockSpawn = vi.hoisted(() => vi.fn());

// Windows starts SteamCMD in a console; the same fake process stands in for it.
vi.mock('./steamcmd-console', async () => ({
  spawnInConsole: (await import('node:child_process')).spawn,
}));
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: mockSpawn,
}));
vi.mock('./steamcmd-log-tail', () => ({ startSteamCmdLogTail: () => () => undefined }));

// Invented values, not real credentials.
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- test fixture value
const PASSWORD_WITH_PAREN = 'ab)cd-Zz9!';
const GUARD_CODE = '7K4X2';

function startSignIn(password: string, write = vi.fn()) {
  const child = Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), { write, writable: true }),
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: vi.fn(),
    // A started process has a pid; 0 keeps killSteamCmd on child.kill, never a real process group.
    pid: 0 as number | undefined,
  });
  mockSpawn.mockReturnValue(child);
  const logs: string[] = [];
  const onFailure = vi.fn();
  const run = runSteamCmdSignIn({
    binaryPath: 'steamcmd',
    args: [],
    getPassword: () => password,
    accountSignIn: true,
    logs,
    onSuccess: vi.fn(),
    onChallenge: vi.fn(),
    onFailure,
  });
  const reason = () => String(onFailure.mock.calls.at(-1)?.[1] ?? '');
  return { child, logs, run, reason };
}

describe('steamcmd sign-in secret redaction', () => {
  beforeEach(() => mockSpawn.mockReset());

  it('leaves no part of a password containing ")" in an ERROR reason', async () => {
    const { child, logs, run, reason } = startSignIn(PASSWORD_WITH_PAREN);
    child.stdout.emit('data', Buffer.from(`ERROR (bad ${PASSWORD_WITH_PAREN} value)\n`));
    child.emit('close', 0);
    const result = await run.done;

    expect(reason()).not.toMatch(/\bab\b/);
    expect(reason()).not.toContain('cd-Zz9');
    expect(logs.join('\n')).not.toContain('cd-Zz9');
    expect(result.output).not.toContain('cd-Zz9');
  });

  it('leaves no part of a password containing ")" in a FAILED reason', async () => {
    const { child, run, reason } = startSignIn(PASSWORD_WITH_PAREN);
    child.stdout.emit('data', Buffer.from(`FAILED (login with ${PASSWORD_WITH_PAREN})\n`));
    child.emit('close', 0);
    await run.done;

    expect(reason()).not.toMatch(/\bab\b/);
    expect(reason()).not.toContain('cd-Zz9');
  });

  it('never shows a submitted Steam Guard code in the reason, logs or output', async () => {
    const { child, logs, run, reason } = startSignIn('plainpw');
    child.stdout.emit('data', Buffer.from('Steam Guard code:'));
    child.stdin.write(`${GUARD_CODE}\n`); // what SteamChallengeService.submitOtp writes
    child.stdout.emit('data', Buffer.from(`ERROR (Invalid code ${GUARD_CODE} rejected)\n`));
    child.emit('close', 0);
    const result = await run.done;

    expect(reason()).not.toContain(GUARD_CODE);
    expect(logs.join('\n')).not.toContain(GUARD_CODE);
    expect(result.output).not.toContain(GUARD_CODE);
  });

  it('keeps a password fragment and the code out of logs and output when the reason is generic', async () => {
    const { child, logs, run } = startSignIn(PASSWORD_WITH_PAREN);
    child.stdin.write(`${GUARD_CODE}\n`);
    child.stdout.emit('data', Buffer.from(`ERROR (bad ${PASSWORD_WITH_PAREN} ${GUARD_CODE})\n`));
    child.emit('close', 0);
    const result = await run.done;

    for (const text of [logs.join('\n'), result.output]) {
      expect(text).not.toContain('cd-Zz9');
      expect(text).not.toContain(GUARD_CODE);
      expect(text).toContain('***');
    }
  });

  it('still masks a password without ")" in logs and output', async () => {
    const { child, logs, run } = startSignIn('plainpw');
    child.stdout.emit('data', Buffer.from('echo plainpw end\n'));
    child.emit('close', 0);
    const result = await run.done;

    expect(logs.join('\n')).toContain('echo *** end');
    expect(result.output).toContain('echo *** end');
    expect(result.output).not.toContain('plainpw');
  });

  it('redacts every code written to stdin, not only the first', async () => {
    const { child, logs, run } = startSignIn('plainpw');
    child.stdin.write('7K4X2\n');
    child.stdin.write('9Q8W1\n');
    child.stdout.emit('data', Buffer.from('tried 7K4X2 then 9Q8W1\n'));
    child.emit('close', 0);
    const result = await run.done;

    expect(logs.join('\n')).toContain('tried *** then ***');
    expect(result.output).toContain('tried *** then ***');
  });

  it('does not turn a whitespace-only stdin write into a secret', async () => {
    const { child, logs, run } = startSignIn('plainpw');
    child.stdin.write('  \n');
    child.stdout.emit('data', Buffer.from('keep this text\n'));
    child.emit('close', 0);
    const result = await run.done;

    expect(logs.join('\n')).toContain('keep this text');
    expect(result.output).toContain('keep this text');
    expect(result.output).not.toContain('***');
  });

  it('passes the arguments through and returns the original write result', () => {
    const original = vi.fn().mockReturnValue(false);
    const { child } = startSignIn('plainpw', original);
    const cb = vi.fn();

    const returned = child.stdin.write('abc\n', cb);

    expect(returned).toBe(false);
    expect(original).toHaveBeenCalledWith('abc\n', cb);
    expect(original.mock.instances.at(-1)).toBe(child.stdin);
  });

  it('keeps vitest spy helpers on the wrapped write', () => {
    const { child } = startSignIn('plainpw');
    child.stdin.write('x\n');

    expect(vi.isMockFunction(child.stdin.write)).toBe(true);
    expect(child.stdin.write).toHaveBeenLastCalledWith('x\n');
  });

  describe('known reasons', () => {
    it.each([
      ['rate limit exceeded', 'Rate Limit Exceeded'],
      ['ACCOUNT DISABLED', 'Account Disabled'],
      ['Account Logon Denied', 'Account Logon Denied'],
      ['invalid login auth code', 'Invalid Login Auth Code'],
      ['Expired Login Auth Code', 'Expired Login Auth Code'],
      ['service unavailable', 'Service Unavailable'],
      ['TIMEOUT', 'Timeout'],
      ['no connection', 'No Connection'],
      [
        'no cached credentials and @nopromptforpassword is set',
        'No cached credentials and @NoPromptForPassword is set',
      ],
    ])('maps "%s" to its canonical text', (echoed, canonical) => {
      const { child, reason } = startSignIn('plainpw');
      child.stdout.emit('data', Buffer.from(`ERROR (${echoed})\n`));

      expect(reason()).toBe(canonical);
    });

    it.each([
      ['FAILED ( Timeout )', 'Timeout'],
      ['ERROR (something new and odd)', 'SteamCMD reported a sign-in error'],
      ['ERROR ()', 'SteamCMD reported a sign-in error'],
    ])('reports "%s" as "%s"', (line, expected) => {
      const { child, reason } = startSignIn('plainpw');
      child.stdout.emit('data', Buffer.from(`${line}\n`));

      expect(reason()).toBe(expected);
    });
  });
});
