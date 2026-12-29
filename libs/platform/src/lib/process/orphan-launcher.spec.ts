import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFakeSystem, FakeChild, osError } from './__fixtures__/fake-process-system';
import { LAUNCH_TIMEOUT_MS, ORPHAN_LAUNCHER_SCRIPT, spawnOrphan } from './orphan-launcher';
import { ProcessSpawnError } from './process-manager.types';

const SPEC = { executable: '/opt/dayz/DayZServer', args: ['-a b', '"c"'], cwd: '/opt/dayz' };
const ENV = { ONLY: '1' };

function start() {
  const child = Object.assign(new FakeChild(), {
    stdin: Object.assign(new EventEmitter(), { end: vi.fn() }),
    stdout: Object.assign(new EventEmitter(), { destroy: vi.fn() }),
    kill: vi.fn(),
  });
  const system = createFakeSystem({ spawn: () => child });
  const result = spawnOrphan(system, SPEC, ENV);
  const reply = (text: string) => child.stdout.emit('data', Buffer.from(text));
  return { child, system, result, reply };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('spawnOrphan (DSM-00273 AC-7)', () => {
  it('runs a Node launcher and hands it the command on stdin, not on its command line', async () => {
    const { child, system, result, reply } = start();
    reply('{"pid":77}\n');
    child.emit('exit', 0);
    await result;

    expect(system.spawnCalls[0]).toEqual({
      command: process.execPath,
      args: ['-e', ORPHAN_LAUNCHER_SCRIPT],
      options: { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: ENV },
    });
    expect(JSON.parse(child.stdin.end.mock.calls[0]?.[0] as string)).toEqual(SPEC);
  });

  it('resolves with the pid only after the launcher has exited', async () => {
    const { child, result, reply } = start();
    const settled = vi.fn();
    void result.then(settled);

    reply('{"pid":');
    reply('77}\n');
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    child.emit('exit', 0);

    await expect(result).resolves.toBe(77);
    expect(child.stdout.destroy).toHaveBeenCalled();
  });

  it('accepts a reply that arrives after the exit', async () => {
    const { child, result, reply } = start();
    child.emit('exit', 0);
    reply('{"pid":77}\n');

    await expect(result).resolves.toBe(77);
  });

  it('passes on the error code of the spawn', async () => {
    const { child, result, reply } = start();
    reply('{"error":"EACCES"}\n');
    child.emit('exit', 0);

    await expect(result).rejects.toMatchObject({
      code: 'SPAWN_FAILED',
      message: "Failed to start '/opt/dayz/DayZServer' (EACCES).",
      details: { osCode: 'EACCES' },
    });
  });

  it.each(['', 'garbage\n', 'null\n', '{"pid":"77"}\n'])(
    'fails when the launcher ends with the output %j',
    async output => {
      const { child, result, reply } = start();
      reply(output);
      child.emit('close');

      await expect(result).rejects.toBeInstanceOf(ProcessSpawnError);
    },
  );

  it('fails when the launcher itself cannot run', async () => {
    const { child, result } = start();
    child.emit('error', osError('ENOENT'));

    await expect(result).rejects.toMatchObject({ details: { osCode: 'ENOENT' } });
  });

  it('fails when the launcher spawn throws', async () => {
    const system = createFakeSystem({
      spawn: () => {
        throw osError('EPERM');
      },
    });

    await expect(spawnOrphan(system, SPEC, ENV)).rejects.toMatchObject({
      code: 'SPAWN_FAILED',
      details: { osCode: 'EPERM' },
    });
  });

  it('survives a launcher that closes stdin early', async () => {
    const { child, result, reply } = start();
    child.stdin.emit('error', osError('EPIPE'));
    reply('{"pid":77}\n');
    child.emit('close');

    await expect(result).resolves.toBe(77);
  });

  it('kills a launcher that does not finish in time', async () => {
    vi.useFakeTimers();
    const { child, result } = start();
    const failure = expect(result).rejects.toMatchObject({ details: { osCode: 'ETIMEDOUT' } });

    await vi.advanceTimersByTimeAsync(LAUNCH_TIMEOUT_MS - 1);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(child.kill).toHaveBeenCalled();
    await failure;
  });
});
