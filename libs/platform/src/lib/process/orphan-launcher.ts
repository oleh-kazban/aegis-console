// Spawns a process whose parent has already exited (DSM-00273). A service stop ends the processes
// it finds by parent pid, so a direct child, even detached, would be ended with Aegis.
import type { ChildProcess } from 'node:child_process';

import { ProcessSpawnError, type SpawnSpec } from './process-manager.types';
import { errnoCode, type ProcessSystem } from './process-system';

export const LAUNCH_TIMEOUT_MS = 15_000;

/** Run by `node -e`: reads the spec from stdin, spawns it, prints the pid and exits. */
export const ORPHAN_LAUNCHER_SCRIPT = `
const { spawn } = require('node:child_process');
const reply = value => process.stdout.write(JSON.stringify(value) + '\\n');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => (input += chunk));
process.stdin.on('end', () => {
  try {
    const { executable, args, cwd } = JSON.parse(input);
    const child = spawn(executable, args, {
      cwd,
      shell: false,
      windowsHide: false,
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', error => reply({ error: error.code || 'SPAWN_FAILED' }));
    child.once('spawn', () => {
      child.unref();
      reply({ pid: child.pid });
    });
  } catch (error) {
    reply({ error: error.code || 'SPAWN_FAILED' });
  }
});
`;

function parseReply(output: string): { pid?: unknown; error?: unknown } {
  try {
    return (JSON.parse(output.split('\n')[0] ?? '') ?? {}) as { pid?: unknown; error?: unknown };
  } catch {
    return {};
  }
}

/** Resolves with the pid once the launcher has ended. DayZ gets `env`, as the launcher does. */
export function spawnOrphan(
  system: ProcessSystem,
  spec: SpawnSpec,
  env: NodeJS.ProcessEnv,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const failed = (osCode?: string) => {
      const reason = osCode ? ` (${osCode})` : '';
      return new ProcessSpawnError(
        'SPAWN_FAILED',
        `Failed to start '${spec.executable}'${reason}.`,
        osCode ? { osCode } : {},
      );
    };

    let launcher: ChildProcess;
    try {
      launcher = system.spawn(process.execPath, ['-e', ORPHAN_LAUNCHER_SCRIPT], {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        env,
      });
    } catch (error) {
      reject(failed(errnoCode(error)));
      return;
    }

    let output = '';
    let exited = false;
    const timer = setTimeout(() => {
      launcher.kill();
      reject(failed('ETIMEDOUT'));
    }, LAUNCH_TIMEOUT_MS);
    const finish = () => {
      clearTimeout(timer);
      // DayZ may have inherited the pipe, which would keep it open until DayZ exits.
      launcher.stdout?.destroy();
      const { pid, error } = parseReply(output);
      if (typeof pid === 'number') resolve(pid);
      else reject(failed(typeof error === 'string' ? error : undefined));
    };
    const finishIfDone = () => {
      if (exited && output.includes('\n')) finish();
    };

    launcher.once('error', error => {
      clearTimeout(timer);
      reject(failed(errnoCode(error)));
    });
    launcher.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      finishIfDone();
    });
    launcher.once('exit', () => {
      exited = true;
      finishIfDone();
    });
    launcher.once('close', finish);
    launcher.stdin?.on('error', () => undefined);
    launcher.stdin?.end(
      JSON.stringify({ executable: spec.executable, args: spec.args, cwd: spec.cwd }),
    );
  });
}
