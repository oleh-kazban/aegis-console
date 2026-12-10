import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { PassThrough, Writable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';

// SteamCMD prints `password:` or `Steam Guard code:` when it is ready to read. A console can show
// input that arrives earlier on screen, so it waits for the prompt.
const PROMPT_REGEX = /(?:password|code):/i;
// Wide enough that the console never wraps a line the detection has to read.
const CONSOLE_COLUMNS = 500;

// Loaded on demand because it is an optional dependency that only Windows uses.
function loadPty(): typeof import('node-pty') {
  return createRequire(import.meta.url)('node-pty') as typeof import('node-pty');
}

/**
 * Starts SteamCMD in a virtual console and returns it in the shape of a child process.
 * For Windows: over a pipe, SteamCMD there holds its output back until it exits, so the request to
 * confirm the sign-in on a phone would arrive too late.
 */
export function spawnInConsole(
  file: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv },
  pty: Pick<typeof import('node-pty'), 'spawn'> = loadPty(),
): ChildProcess {
  const terminal = pty.spawn(file, args, {
    cols: CONSOLE_COLUMNS,
    rows: 50,
    cwd: options.cwd,
    env: options.env,
  });

  let prompted = false;
  let seen = '';
  const waiting: string[] = [];
  // A console reads Enter as a carriage return.
  const send = (text: string) => terminal.write(text.replace(/\n/g, '\r'));

  const stdin = new Writable({
    decodeStrings: false,
    write(chunk, _encoding, done) {
      if (prompted) send(String(chunk));
      else waiting.push(String(chunk));
      done();
    },
  });
  const stdout = new PassThrough();
  const child = Object.assign(new EventEmitter(), {
    pid: terminal.pid,
    stdin,
    stdout,
    stderr: null,
    killed: false,
    kill: () => {
      child.killed = true;
      terminal.kill();
      return true;
    },
  });

  terminal.onData(data => {
    const text = stripVTControlCharacters(data);
    stdout.write(text);
    if (prompted) return;
    seen = (seen + text).slice(-200);
    if (!PROMPT_REGEX.test(seen)) return;
    prompted = true;
    waiting.splice(0).forEach(send);
  });
  terminal.onExit(({ exitCode }) => {
    stdin.destroy();
    child.emit('close', exitCode);
  });

  return child as unknown as ChildProcess;
}
