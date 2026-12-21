import { zipSync } from 'fflate';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { extractZipSafely, installSteamCmd } from './steam-install.service';

describe('steam-install.service', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-steam-install-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects zip-slip traversal entries', () => {
    const malicious = zipSync({
      '../escape.exe': new Uint8Array([1, 2, 3]),
    });
    const dest = path.join(tmpDir, 'out');
    fs.mkdirSync(dest, { recursive: true });

    expect(() => extractZipSafely(malicious, dest)).toThrowError(/traversal/i);
  });

  it('downloads and extracts Windows steamcmd.zip atomically into targetDir', async () => {
    const archive = zipSync({
      'steamcmd.exe': new Uint8Array([0x4d, 0x5a, 0x90, 0x00]),
    });
    const targetDir = path.join(tmpDir, 'steamcmd');

    const installedPath = await installSteamCmd({
      targetDir,
      platform: 'win32',
      fetchFn: async () => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        arrayBuffer: async () =>
          archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength),
      }),
    });

    expect(installedPath).toBe(path.join(targetDir, 'steamcmd.exe'));
    expect(fs.existsSync(installedPath)).toBe(true);
  });

  it('fails with STEAMCMD_INSTALL_FAILED when archive omits expected binary', async () => {
    const archive = zipSync({
      'readme.txt': new Uint8Array([0x68, 0x69]),
    });
    const targetDir = path.join(tmpDir, 'steamcmd');

    await expect(
      installSteamCmd({
        targetDir,
        platform: 'win32',
        fetchFn: async () => ({
          ok: true,
          status: 200,
          statusText: 'OK',
          arrayBuffer: async () =>
            archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength),
        }),
      }),
    ).rejects.toMatchObject({
      errorCode: 'STEAMCMD_INSTALL_FAILED',
    });
    expect(fs.existsSync(targetDir)).toBe(false);
  });
});
