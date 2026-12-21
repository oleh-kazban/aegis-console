import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { initDatabase } from '@aegis/database';

import { probeSteamCmdPath, SteamHealthService } from './steam-health.service';

describe('SteamHealthService', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-steam-health-'));
  });

  afterEach(() => {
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
});
