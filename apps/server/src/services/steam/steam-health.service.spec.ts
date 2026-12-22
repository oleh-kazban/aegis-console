import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initDatabase } from '@aegis/database';

import { probeSteamCmdPath, SteamHealthService } from './steam-health.service';

describe('SteamHealthService', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-steam-health-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reports not_configured when path is null or blank', async () => {
    const res = await probeSteamCmdPath(null);
    expect(res.status).toBe('not_configured');
    expect(res.resolvedPath).toBeNull();
  });

  it('reports not_found when file does not exist', async () => {
    const missing = path.join(tmpDir, 'steamcmd.exe');
    const res = await probeSteamCmdPath(missing);
    expect(res.status).toBe('not_found');
    expect(res.resolvedPath).toBe(missing);
  });

  it('reports ready when steamcmd.exe exists inside a configured directory', async () => {
    const bin = path.join(tmpDir, 'steamcmd.exe');
    fs.writeFileSync(bin, 'fake');
    const res = await probeSteamCmdPath(tmpDir, 'win32');
    expect(res.status).toBe('ready');
    expect(res.resolvedPath).toBe(path.resolve(bin));
  });

  it('throws 409 INVALID_STEAMCMD_PATH from assertReady when unconfigured', async () => {
    const dbInstance = initDatabase({ dbPath: ':memory:', vaultKeyDir: tmpDir });
    try {
      const service = new SteamHealthService(dbInstance.db);
      const health = await service.refresh();
      expect(health.status).toBe('not_configured');
      await expect(service.assertReady()).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'INVALID_STEAMCMD_PATH',
      });
    } finally {
      dbInstance.close();
    }
  });

  describe('probeSteamCmdPath failure modes', () => {
    const fileStat = { isDirectory: () => false } as unknown as fs.Stats;

    it('reports not_found for a relative path without touching the disk', async () => {
      const stat = vi.spyOn(fs.promises, 'stat');

      const res = await probeSteamCmdPath('tools/steamcmd.exe', 'win32');

      expect(res).toEqual({
        status: 'not_found',
        resolvedPath: null,
        reason: 'SteamCMD path must be an absolute path for this host.',
      });
      expect(stat).not.toHaveBeenCalled();
    });

    it('reports not_found for a path of the other platform family', async () => {
      const res = await probeSteamCmdPath('C:\\steamcmd\\steamcmd.exe', 'linux');

      expect(res.status).toBe('not_found');
      expect(res.reason).toBe('SteamCMD path must be an absolute path for this host.');
    });

    it('reports not_found with the system error when the path cannot be resolved', async () => {
      const denied = Object.assign(new Error('permission denied'), { code: 'EPERM' });
      vi.spyOn(fs.promises, 'stat').mockRejectedValue(denied);

      const res = await probeSteamCmdPath(path.join(tmpDir, 'steamcmd.exe'), 'win32');

      expect(res).toEqual({
        status: 'not_found',
        resolvedPath: null,
        reason: 'permission denied',
      });
    });

    it('reports not_found for a folder holding neither steamcmd.exe nor steamcmd.sh', async () => {
      const res = await probeSteamCmdPath(tmpDir, 'win32');

      expect(res.status).toBe('not_found');
      expect(res.resolvedPath).toBe(path.resolve(tmpDir));
      expect(res.reason).toBe(
        `Directory '${path.resolve(tmpDir)}' does not contain steamcmd.exe or steamcmd.sh.`,
      );
    });

    it('reports not_found when inspecting the binary fails after it was found', async () => {
      const bin = path.join(tmpDir, 'steamcmd.exe');
      fs.writeFileSync(bin, 'fake');
      vi.spyOn(fs.promises, 'stat')
        .mockResolvedValueOnce(fileStat)
        .mockRejectedValueOnce(new Error('disk error'));

      const res = await probeSteamCmdPath(bin, 'win32');

      expect(res).toEqual({
        status: 'not_found',
        resolvedPath: path.resolve(bin),
        reason: 'Failed to inspect SteamCMD path: disk error',
      });
    });

    describe('on a non-Windows host layout', () => {
      const BIN = '/opt/steamcmd/steamcmd.sh';

      it('reports not_executable when the binary lacks the execute permission', async () => {
        vi.spyOn(fs.promises, 'stat').mockResolvedValue(fileStat);
        vi.spyOn(fs.promises, 'access').mockImplementation(async (_target, mode) => {
          if (mode === fs.constants.X_OK) throw new Error('EACCES');
        });

        const res = await probeSteamCmdPath(BIN, 'linux');

        expect(res.status).toBe('not_executable');
        expect(res.resolvedPath).toBe(path.resolve(BIN));
        expect(res.reason).toBe(`SteamCMD binary '${path.resolve(BIN)}' is not executable.`);
      });

      it('reports ready when the binary is executable', async () => {
        vi.spyOn(fs.promises, 'stat').mockResolvedValue(fileStat);
        const access = vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);

        const res = await probeSteamCmdPath(BIN, 'linux');

        expect(res).toEqual({
          status: 'ready',
          resolvedPath: path.resolve(BIN),
          reason: null,
        });
        expect(access).toHaveBeenCalledWith(path.resolve(BIN), fs.constants.X_OK);
      });
    });
  });
});
