import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SERVER_WARNING_CODE } from '@aegis/api-contracts';

import { detectInstallPathWarnings } from './install-path-warnings';
import { serverExecutableName } from './server-fs-inspector.service';

describe('serverExecutableName', () => {
  it('is DayZServer_x64.exe on Windows', () => {
    expect(serverExecutableName('win32')).toBe('DayZServer_x64.exe');
  });

  it.each<NodeJS.Platform>(['linux', 'darwin'])('is DayZServer on %s', platform => {
    expect(serverExecutableName(platform)).toBe('DayZServer');
  });
});

describe('detectInstallPathWarnings', () => {
  const platform = process.platform;
  let root: string;

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-install-warn-')));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('returns no warning when the folder and the server executable exist', () => {
    fs.writeFileSync(path.join(root, serverExecutableName(platform)), '');

    expect(detectInstallPathWarnings(root, platform)).toEqual([]);
  });

  it('warns INSTALL_PATH_MISSING when the folder does not exist', () => {
    const warnings = detectInstallPathWarnings(path.join(root, 'not', 'here'), platform);

    expect(warnings.map(w => w.code)).toEqual([SERVER_WARNING_CODE.INSTALL_PATH_MISSING]);
    expect(warnings[0].message).not.toBe('');
  });

  it('warns INSTALL_PATH_MISSING when the path is a file, not a folder', () => {
    const file = path.join(root, 'a-file');
    fs.writeFileSync(file, 'x');

    expect(detectInstallPathWarnings(file, platform).map(w => w.code)).toEqual([
      SERVER_WARNING_CODE.INSTALL_PATH_MISSING,
    ]);
  });

  it('warns INSTALL_PATH_MISSING for a path that is not host-absolute', () => {
    expect(detectInstallPathWarnings('relative/install', platform).map(w => w.code)).toEqual([
      SERVER_WARNING_CODE.INSTALL_PATH_MISSING,
    ]);
  });

  it('warns SERVER_EXECUTABLE_MISSING when the folder has no executable', () => {
    expect(detectInstallPathWarnings(root, platform).map(w => w.code)).toEqual([
      SERVER_WARNING_CODE.SERVER_EXECUTABLE_MISSING,
    ]);
  });

  it('warns SERVER_EXECUTABLE_MISSING when the executable name is a directory', () => {
    fs.mkdirSync(path.join(root, serverExecutableName(platform)));

    expect(detectInstallPathWarnings(root, platform).map(w => w.code)).toEqual([
      SERVER_WARNING_CODE.SERVER_EXECUTABLE_MISSING,
    ]);
  });

  it('returns at most one warning', () => {
    expect(detectInstallPathWarnings(path.join(root, 'gone'), platform)).toHaveLength(1);
    expect(detectInstallPathWarnings(root, platform)).toHaveLength(1);
  });

  it('does not create or change anything on disk', () => {
    const before = fs.readdirSync(root);

    detectInstallPathWarnings(root, platform);
    detectInstallPathWarnings(path.join(root, 'gone'), platform);

    expect(fs.readdirSync(root)).toEqual(before);
    expect(fs.existsSync(path.join(root, 'gone'))).toBe(false);
  });
});
