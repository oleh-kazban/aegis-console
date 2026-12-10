import { beforeEach, describe, expect, it, vi } from 'vitest';

import { spawnInConsole } from './steamcmd-console';

describe('spawnInConsole', () => {
  let emit: (data: string) => void;
  let exit: (event: { exitCode: number }) => void;
  const terminal = {
    pid: 42,
    write: vi.fn(),
    kill: vi.fn(),
    onData: (listener: typeof emit) => (emit = listener),
    onExit: (listener: typeof exit) => (exit = listener),
  };
  const pty = { spawn: vi.fn(() => terminal) };

  const start = () => spawnInConsole('steamcmd.exe', ['+quit'], { cwd: 'C:\\steam' }, pty as never);

  beforeEach(() => vi.clearAllMocks());

  it('starts the program with its arguments and folder', () => {
    const child = start();

    expect(pty.spawn).toHaveBeenCalledWith(
      'steamcmd.exe',
      ['+quit'],
      expect.objectContaining({ cwd: 'C:\\steam' }),
    );
    expect(child.pid).toBe(42);
  });

  it('holds input back until SteamCMD asks for it, then sends it with Enter', () => {
    const child = start();
    child.stdin?.write('invented-password\n');
    emit('Loading Steam API...OK\r\n');
    expect(terminal.write).not.toHaveBeenCalled();

    emit('pass');
    emit('word: ');

    expect(terminal.write).toHaveBeenCalledExactlyOnceWith('invented-password\r');
  });

  it('sends a Steam Guard code typed after the prompt at once', () => {
    const child = start();
    emit('Steam Guard code:');

    child.stdin?.write('ABCDE\n');

    expect(terminal.write).toHaveBeenCalledExactlyOnceWith('ABCDE\r');
  });

  it('passes the output on without the console control codes', async () => {
    const child = start();
    const chunk = new Promise(resolve => child.stdout?.once('data', resolve));

    emit('\u001b[0mPlease confirm the login\u001b[K');

    expect(String(await chunk)).toBe('Please confirm the login');
  });

  it('reports the exit code and closes standard input', () => {
    const child = start();
    const closed = vi.fn();
    child.on('close', closed);

    exit({ exitCode: 5 });

    expect(closed).toHaveBeenCalledWith(5);
    expect(child.stdin?.destroyed).toBe(true);
  });

  it('stops the program', () => {
    const child = start();

    child.kill('SIGTERM');

    expect(terminal.kill).toHaveBeenCalled();
    expect(child.killed).toBe(true);
  });
});
