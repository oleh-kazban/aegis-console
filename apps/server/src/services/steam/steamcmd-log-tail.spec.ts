import fs, { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startSteamCmdLogTail, steamCmdLogFiles } from './steamcmd-log-tail';

const HOST_PLATFORM = process.platform;
const setPlatform = (value: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { value });

describe('steamCmdLogFiles (apps/server/src/services/steam/steamcmd-log-tail)', () => {
  const BINARY = path.join(os.tmpdir(), 'steamcmd', 'steamcmd.exe');
  const DIR = path.dirname(BINARY);

  afterEach(() => setPlatform(HOST_PLATFORM));

  it.each(['win32', 'darwin'] as const)(
    'returns only <binary dir>/logs/console_log.txt on %s',
    platform => {
      setPlatform(platform);

      expect(steamCmdLogFiles(BINARY)).toEqual([path.join(DIR, 'logs', 'console_log.txt')]);
    },
  );

  it('returns the HOME-based Steam/logs file and the Windows layout on linux', () => {
    setPlatform('linux');

    expect(steamCmdLogFiles(BINARY)).toEqual([
      path.join(DIR, 'Steam', 'logs', 'console_log.txt'),
      path.join(DIR, 'logs', 'console_log.txt'),
    ]);
  });
});

describe('startSteamCmdLogTail (apps/server/src/services/steam/steamcmd-log-tail)', () => {
  let dir: string;
  let binary: string;
  let logFile: string;
  let onText: ReturnType<typeof vi.fn<(text: string) => void>>;
  let stop: (() => void) | undefined;

  const poll = () => vi.advanceTimersByTimeAsync(200);
  const received = () => onText.mock.calls.map(call => call[0]).join('');

  beforeEach(() => {
    vi.useFakeTimers();
    setPlatform('win32');
    dir = mkdtempSync(path.join(os.tmpdir(), 'aegis-log-tail-'));
    binary = path.join(dir, 'steamcmd.exe');
    logFile = path.join(dir, 'logs', 'console_log.txt');
    mkdirSync(path.join(dir, 'logs'));
    onText = vi.fn<(text: string) => void>();
    stop = undefined;
  });

  afterEach(() => {
    stop?.();
    vi.restoreAllMocks();
    vi.useRealTimers();
    setPlatform(HOST_PLATFORM);
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports only text written after the start, never the older runs', async () => {
    writeFileSync(logFile, '[2026-12-08 23:00:00] Steam Guard code:\n');
    stop = startSteamCmdLogTail(binary, onText);

    appendFileSync(logFile, '[2026-12-08 23:24:01] Loading Steam API...\n');
    await poll();

    expect(received()).toBe('[2026-12-08 23:24:01] Loading Steam API...\n');
  });

  it('does not call back while nothing new was written', async () => {
    writeFileSync(logFile, 'old\n');
    stop = startSteamCmdLogTail(binary, onText);

    await vi.advanceTimersByTimeAsync(2_000);

    expect(onText).not.toHaveBeenCalled();
  });

  it('polls about every 200 ms', async () => {
    writeFileSync(logFile, '');
    stop = startSteamCmdLogTail(binary, onText);
    appendFileSync(logFile, 'line\n');

    await vi.advanceTimersByTimeAsync(199);
    expect(onText).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onText).toHaveBeenCalledWith('line\n');
  });

  it('reads a file that is missing at the start from its beginning once it appears', async () => {
    stop = startSteamCmdLogTail(binary, onText);
    await poll();
    expect(onText).not.toHaveBeenCalled();

    writeFileSync(logFile, 'Steam Guard code:');
    await poll();

    expect(received()).toBe('Steam Guard code:');
  });

  it('reads a truncated or rotated file from its start', async () => {
    writeFileSync(logFile, 'a long line from an older run that is replaced\n');
    stop = startSteamCmdLogTail(binary, onText);

    writeFileSync(logFile, 'new\n');
    await poll();

    expect(received()).toBe('new\n');
  });

  it('reads at most 64 KiB per poll and the rest on the next poll', async () => {
    writeFileSync(logFile, '');
    stop = startSteamCmdLogTail(binary, onText);
    appendFileSync(logFile, 'a'.repeat(100 * 1024));

    await poll();
    expect(onText).toHaveBeenCalledTimes(1);
    expect(onText.mock.calls[0]?.[0]).toHaveLength(64 * 1024);

    await poll();
    expect(onText).toHaveBeenCalledTimes(2);
    expect(onText.mock.calls[1]?.[0]).toHaveLength(100 * 1024 - 64 * 1024);
  });

  it('keeps a UTF-8 character split across two reads whole', async () => {
    writeFileSync(logFile, '');
    stop = startSteamCmdLogTail(binary, onText);
    const bytes = Buffer.from('é', 'utf8');

    appendFileSync(logFile, Buffer.concat([Buffer.from('caf'), bytes.subarray(0, 1)]));
    await poll();
    appendFileSync(logFile, bytes.subarray(1));
    await poll();

    expect(received()).toBe('café');
    expect(received()).not.toContain('�');
  });

  it('passes a line split across two reads in order', async () => {
    writeFileSync(logFile, '');
    stop = startSteamCmdLogTail(binary, onText);

    appendFileSync(logFile, '[2026-12-08 23:24:02] Steam Guard co');
    await poll();
    appendFileSync(logFile, 'de:');
    await poll();

    expect(onText).toHaveBeenCalledTimes(2);
    expect(received()).toBe('[2026-12-08 23:24:02] Steam Guard code:');
  });

  it('stops polling and leaves no timer after stop', async () => {
    writeFileSync(logFile, '');
    stop = startSteamCmdLogTail(binary, onText);
    expect(vi.getTimerCount()).toBe(1);

    stop();
    appendFileSync(logFile, 'after stop\n');
    await vi.advanceTimersByTimeAsync(2_000);

    expect(vi.getTimerCount()).toBe(0);
    expect(onText).not.toHaveBeenCalled();
  });

  it('tails <binary dir>/Steam/logs/console_log.txt on linux', async () => {
    setPlatform('linux');
    const linuxLog = path.join(dir, 'Steam', 'logs', 'console_log.txt');
    mkdirSync(path.dirname(linuxLog), { recursive: true });
    writeFileSync(linuxLog, 'old\n');
    stop = startSteamCmdLogTail(binary, onText);

    appendFileSync(linuxLog, 'Two-factor code:');
    await poll();

    expect(received()).toBe('Two-factor code:');
  });

  it('also tails the Windows layout on linux', async () => {
    setPlatform('linux');
    writeFileSync(logFile, 'old\n');
    stop = startSteamCmdLogTail(binary, onText);

    appendFileSync(logFile, 'Steam Guard code:');
    await poll();

    expect(received()).toBe('Steam Guard code:');
  });

  it('does not tail the linux Steam/logs file on Windows', async () => {
    const linuxLog = path.join(dir, 'Steam', 'logs', 'console_log.txt');
    mkdirSync(path.dirname(linuxLog), { recursive: true });
    writeFileSync(linuxLog, '');
    stop = startSteamCmdLogTail(binary, onText);

    appendFileSync(linuxLog, 'Steam Guard code:');
    await poll();

    expect(onText).not.toHaveBeenCalled();
  });

  it('skips a failed read and reads the same bytes on the next poll', async () => {
    writeFileSync(logFile, '');
    stop = startSteamCmdLogTail(binary, onText);
    appendFileSync(logFile, 'Steam Guard code:');
    vi.spyOn(fs, 'openSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    });

    await poll();
    expect(onText).not.toHaveBeenCalled();

    await poll();
    expect(received()).toBe('Steam Guard code:');
  });

  it('closes the file after a read that fails', async () => {
    writeFileSync(logFile, '');
    stop = startSteamCmdLogTail(binary, onText);
    appendFileSync(logFile, 'text');
    const read = vi.spyOn(fs, 'readSync').mockImplementationOnce(() => {
      throw new Error('EIO');
    });
    const close = vi.spyOn(fs, 'closeSync');

    await poll();

    expect(read).toHaveBeenCalledTimes(1);
    expect(onText).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
