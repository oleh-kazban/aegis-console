import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Server } from '@aegis/database';

import { PlayerWhitelistService } from './player-whitelist.service';

let installPath: string;
const service = new PlayerWhitelistService({ backupRootDir: 'unused' });
const server = () => ({ id: 'a', installPath }) as Server;

beforeEach(() => {
  installPath = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-wl-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(installPath, { recursive: true, force: true });
});

describe('PlayerWhitelistService filesystem failures', () => {
  it('refuses an install folder whose real path cannot be resolved', () => {
    vi.spyOn(fs, 'realpathSync').mockImplementation(() => {
      throw new Error('EACCES');
    });

    expect(() => service.list(server())).toThrow(
      expect.objectContaining({ errorCode: 'CONFIG_PATH_INVALID' }),
    );
  });

  it('keeps the flag from serverDZ.cfg when whitelist.txt cannot be read', () => {
    fs.writeFileSync(path.join(installPath, 'serverDZ.cfg'), 'enableWhitelist = 1;\n');
    fs.mkdirSync(path.join(installPath, 'whitelist.txt'));

    expect(service.list(server())).toEqual({ entries: null, enableWhitelist: true });
  });

  it('reports the flag as unknown when serverDZ.cfg cannot be read', () => {
    fs.writeFileSync(path.join(installPath, 'serverDZ.cfg'), 'enableWhitelist = 1;\n');
    const read = fs.readFileSync;
    vi.spyOn(fs, 'readFileSync').mockImplementation(((file: string, options: BufferEncoding) => {
      if (String(file).endsWith('serverDZ.cfg')) throw new Error('EACCES');
      return read(file, options);
    }) as typeof fs.readFileSync);

    expect(service.list(server())).toEqual({ entries: [], enableWhitelist: null });
  });
});
