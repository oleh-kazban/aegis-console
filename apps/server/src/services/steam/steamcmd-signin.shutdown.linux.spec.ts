import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';

import { endSteamCmdProcesses, startSteamCmd } from './steamcmd-signin';

// Real processes and signals: the only group signalled is the one of the child started here.

const STUBBORN = `process.on('SIGTERM', () => {});
process.stdout.write('ready');
setInterval(() => {}, 1_000);`;

describe.skipIf(process.platform === 'win32')('endSteamCmdProcesses with a real child', () => {
  let child: ChildProcess | undefined;

  afterEach(() => {
    const pid = child?.pid;
    // Only while it runs: the pid of an exited child may belong to someone else.
    if (pid && pid > 1 && child?.exitCode === null && child.signalCode === null) {
      process.kill(-pid, 'SIGKILL');
    }
  });

  it('ends a child that ignores SIGTERM before it returns (AC-10)', async () => {
    child = startSteamCmd(process.execPath, ['-e', STUBBORN]);
    const { pid, stdout } = child;
    if (!pid || pid <= 1 || !stdout) throw new Error('the test child did not start');
    await once(stdout, 'data');

    await endSteamCmdProcesses(300);

    expect(child.signalCode).toBe('SIGKILL');
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
  }, 10_000);
});
