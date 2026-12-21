import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { linkWorkshopMod, probeModInstallStatus, unlinkServerMod } from './mod-link.service';

describe('mod-link.service', () => {
  let tmpDir: string;
  let installPath: string;
  let workshopDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-link-'));
    installPath = path.join(tmpDir, 'server');
    workshopDir = path.join(tmpDir, 'workshop', '1559212036');
    fs.mkdirSync(installPath, { recursive: true });
    fs.mkdirSync(path.join(workshopDir, 'addons'), { recursive: true });
    fs.writeFileSync(path.join(workshopDir, 'meta.cpp'), 'publishedid = 1559212036;\n');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('links a downloaded Workshop mod into server installPath and unlinks safely', () => {
    const linkPath = linkWorkshopMod({
      installPath,
      folderName: '@CF',
      workshopDir,
      workshopId: '1559212036',
    });

    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(
      probeModInstallStatus({
        installPath,
        folderName: '@CF',
        enabled: true,
        loadTarget: 'client_server',
      }),
    ).toBe('installed');

    expect(unlinkServerMod(installPath, '@CF')).toBe(true);
    expect(fs.existsSync(linkPath)).toBe(false);
    // Shared Workshop cache stays intact
    expect(fs.existsSync(workshopDir)).toBe(true);
  });

  it('refuses to overwrite or unlink a real (non-link) mod directory', () => {
    const realDir = path.join(installPath, '@LocalMod');
    fs.mkdirSync(realDir, { recursive: true });

    expect(() =>
      linkWorkshopMod({
        installPath,
        folderName: '@LocalMod',
        workshopDir,
        workshopId: '1559212036',
      }),
    ).toThrowError(/real directory already exists/i);

    expect(unlinkServerMod(installPath, '@LocalMod')).toBe(false);
    expect(fs.existsSync(realDir)).toBe(true);
  });

  it('rejects linking when meta.cpp publishedid mismatches', () => {
    fs.writeFileSync(path.join(workshopDir, 'meta.cpp'), 'publishedid = 9999999999;\n');
    expect(() =>
      linkWorkshopMod({
        installPath,
        folderName: '@CF',
        workshopDir,
        workshopId: '1559212036',
      }),
    ).toThrowError(/publishedid/i);
  });
});
