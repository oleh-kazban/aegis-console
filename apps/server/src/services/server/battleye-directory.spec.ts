import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveBattlEyeDirectory } from './battleye-config.service';

let installPath: string;
let battleye: string;

beforeEach(() => {
  installPath = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-be-')));
  battleye = path.join(installPath, 'profiles', 'BattlEye');
  fs.mkdirSync(battleye, { recursive: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(installPath, { recursive: true, force: true });
});

const resolve = () => resolveBattlEyeDirectory({ installPath, profilePath: 'profiles' });

describe('resolveBattlEyeDirectory', () => {
  it('returns the real path of the existing folder', () => {
    expect(resolve()).toBe(battleye);
  });

  it('refuses a folder whose real path leaves the installation', () => {
    const realpath = fs.realpathSync;
    vi.spyOn(fs, 'realpathSync').mockImplementation(((target: string) =>
      target === battleye ? os.tmpdir() : realpath(target)) as typeof fs.realpathSync);

    expect(resolve).toThrow(expect.objectContaining({ params: { reason: 'outsideInstall' } }));
  });

  it('names a BattlEye entry that is a file as not a directory', () => {
    fs.rmSync(battleye, { recursive: true });
    fs.writeFileSync(battleye, 'x');

    expect(resolve).toThrow(expect.objectContaining({ params: { reason: 'notDirectory' } }));
  });
});
