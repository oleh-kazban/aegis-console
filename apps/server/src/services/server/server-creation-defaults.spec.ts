import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('./server-dz-config.service', async importOriginal => {
  const actual = await importOriginal<typeof import('./server-dz-config.service')>();
  return {
    ...actual,
    resolveInstallRoot: vi.fn(actual.resolveInstallRoot),
    readServerDzConfig: vi.fn(actual.readServerDzConfig),
  };
});

import { ConfigStorageError } from './config-atomic-writer';
import {
  DEFAULT_MISSION_PATH,
  DEFAULT_PROFILE_PATH,
  readDiskCreationDefaults,
} from './server-creation-defaults';
import { readServerDzConfig, resolveInstallRoot } from './server-dz-config.service';

const EMPTY = {
  explicitQueryPort: null,
  maxPlayers: null,
  missionTemplate: null,
  discoveredMissionPath: null,
};

describe('server-creation-defaults', () => {
  let tempRoot: string;

  beforeAll(() => {
    tempRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-creation-defaults-')));
  });

  afterAll(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.mocked(resolveInstallRoot).mockClear();
    vi.mocked(readServerDzConfig).mockClear();
  });

  const makeInstall = (cfg?: string) => {
    const dir = fs.mkdtempSync(path.join(tempRoot, 'install-'));
    fs.mkdirSync(path.join(dir, 'mpmissions'), { recursive: true });
    if (cfg !== undefined) fs.writeFileSync(path.join(dir, 'serverDZ.cfg'), cfg);
    return dir;
  };

  it('exposes the documented default profile and mission paths', () => {
    expect(DEFAULT_PROFILE_PATH).toBe('profiles');
    expect(DEFAULT_MISSION_PATH).toBe('mpmissions/dayzOffline.chernarusplus');
  });

  it('returns empty defaults for an install path that does not exist', () => {
    expect(readDiskCreationDefaults(path.join(tempRoot, 'missing'), process.platform)).toEqual(
      EMPTY,
    );
  });

  it('rethrows an unexpected error raised while resolving the install root', () => {
    vi.mocked(resolveInstallRoot).mockImplementationOnce(() => {
      throw new TypeError('disk exploded');
    });

    expect(() => readDiskCreationDefaults(tempRoot, process.platform)).toThrow('disk exploded');
  });

  it('adopts query port, max players and mission template from serverDZ.cfg', () => {
    const dir = makeInstall(
      'maxPlayers = 42;\nsteamQueryPort = 27055;\nclass Missions { class DayZ { template = "dayzOffline.enoch"; }; };\n',
    );

    expect(readDiskCreationDefaults(dir, process.platform)).toEqual({
      explicitQueryPort: 27055,
      maxPlayers: 42,
      missionTemplate: 'dayzOffline.enoch',
      discoveredMissionPath: null,
    });
  });

  it('returns only the discovered mission when serverDZ.cfg is absent', () => {
    const dir = makeInstall();
    const mission = path.join(dir, 'mpmissions', 'alpha.sakhal');
    fs.mkdirSync(mission, { recursive: true });
    fs.writeFileSync(path.join(mission, 'init.c'), 'void main() {}');

    expect(readDiskCreationDefaults(dir, process.platform)).toEqual({
      ...EMPTY,
      discoveredMissionPath: 'mpmissions/alpha.sakhal',
    });
  });

  it('keeps the discovered mission and drops cfg values when serverDZ.cfg cannot be read', () => {
    const dir = makeInstall();
    const mission = path.join(dir, 'mpmissions', 'alpha.sakhal');
    fs.mkdirSync(mission, { recursive: true });
    fs.writeFileSync(path.join(mission, 'init.c'), 'void main() {}');
    vi.mocked(readServerDzConfig).mockImplementationOnce(() => {
      throw new ConfigStorageError('CONFIG_PATH_INVALID', 'unreadable');
    });

    expect(readDiskCreationDefaults(dir, process.platform)).toEqual({
      ...EMPTY,
      discoveredMissionPath: 'mpmissions/alpha.sakhal',
    });
  });

  it('rethrows an unexpected error raised while reading serverDZ.cfg', () => {
    const dir = makeInstall('maxPlayers = 10;\n');
    vi.mocked(readServerDzConfig).mockImplementationOnce(() => {
      throw new TypeError('read exploded');
    });

    expect(() => readDiskCreationDefaults(dir, process.platform)).toThrow('read exploded');
  });
});
