import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ServiceError } from '../service-error';

import {
  linkWorkshopMod,
  ModLinkError,
  normalizeLinuxModCase,
  probeModInstallStatus,
  unlinkServerMod,
} from './mod-link.service';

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
    ).toThrow(/real directory already exists/i);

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
    ).toThrow(/publishedid/i);
  });

  it('keeps the files of a real mod directory when linking is refused and when unlinking', () => {
    const realDir = path.join(installPath, '@LocalMod');
    fs.mkdirSync(path.join(realDir, 'addons'), { recursive: true });
    fs.writeFileSync(path.join(realDir, 'addons', 'a.pbo'), 'local');

    expect(() =>
      linkWorkshopMod({
        installPath,
        folderName: '@LocalMod',
        workshopDir,
        workshopId: '1559212036',
      }),
    ).toThrow(expect.objectContaining({ errorCode: 'MOD_ALREADY_INSTALLED' }));
    expect(unlinkServerMod(installPath, '@LocalMod')).toBe(false);

    expect(fs.lstatSync(realDir).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(realDir, 'addons', 'a.pbo'), 'utf8')).toBe('local');
  });

  it('removes only the link on unlink and leaves every Workshop cache file intact', () => {
    fs.writeFileSync(path.join(workshopDir, 'addons', 'cf.pbo'), 'cache');
    const linkPath = linkWorkshopMod({
      installPath,
      folderName: '@CF',
      workshopDir,
      workshopId: '1559212036',
    });
    expect(fs.readFileSync(path.join(linkPath, 'addons', 'cf.pbo'), 'utf8')).toBe('cache');

    expect(unlinkServerMod(installPath, '@CF')).toBe(true);

    expect(fs.existsSync(linkPath)).toBe(false);
    expect(fs.readFileSync(path.join(workshopDir, 'addons', 'cf.pbo'), 'utf8')).toBe('cache');
    expect(fs.existsSync(path.join(workshopDir, 'meta.cpp'))).toBe(true);
  });

  it('replaces an existing link with a fresh one instead of failing', () => {
    const args = { installPath, folderName: '@CF', workshopDir, workshopId: '1559212036' };
    linkWorkshopMod(args);

    const linkPath = linkWorkshopMod(args);

    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(path.join(linkPath, 'meta.cpp'))).toBe(true);
  });

  it('returns false when unlinking a mod that does not exist', () => {
    expect(unlinkServerMod(installPath, '@Nope')).toBe(false);
  });

  it('returns false when unlinking with an empty or invalid folder name', () => {
    expect(unlinkServerMod(installPath, '   ')).toBe(false);
    expect(unlinkServerMod(installPath, 'NoAt')).toBe(false);
    expect(unlinkServerMod(installPath, '@..')).toBe(false);
  });

  it('returns false when unlinking from an install path that does not exist', () => {
    expect(unlinkServerMod(path.join(tmpDir, 'missing'), '@CF')).toBe(false);
  });

  describe('linkWorkshopMod refusals', () => {
    const base = () => ({ installPath, folderName: '@CF', workshopDir, workshopId: '1559212036' });

    it('rejects an invalid folder name with 400 VALIDATION_FAILED', () => {
      expect(() => linkWorkshopMod({ ...base(), folderName: 'CF' })).toThrow(
        expect.objectContaining({ statusCode: 400, errorCode: 'VALIDATION_FAILED' }),
      );
    });

    it('rejects a missing install path with 400 STORAGE_PATH_INVALID', () => {
      expect(() =>
        linkWorkshopMod({ ...base(), installPath: path.join(tmpDir, 'missing') }),
      ).toThrow(expect.objectContaining({ statusCode: 400, errorCode: 'STORAGE_PATH_INVALID' }));
    });

    it('rejects missing downloaded content with 404 MOD_NOT_FOUND', () => {
      expect(() =>
        linkWorkshopMod({ ...base(), workshopDir: path.join(tmpDir, 'workshop', 'nope') }),
      ).toThrow(expect.objectContaining({ statusCode: 404, errorCode: 'MOD_NOT_FOUND' }));
      expect(fs.existsSync(path.join(installPath, '@CF'))).toBe(false);
    });

    it.skipIf(process.platform === 'win32')(
      'lowercases the downloaded files before linking on linux',
      () => {
        fs.writeFileSync(path.join(workshopDir, 'addons', 'Big.PBO'), 'x');

        const linkPath = linkWorkshopMod({ ...base(), platform: 'linux' });

        expect(fs.readdirSync(path.join(workshopDir, 'addons'))).toEqual(['big.pbo']);
        expect(fs.existsSync(path.join(linkPath, 'addons', 'big.pbo'))).toBe(true);
      },
    );

    it.runIf(process.platform === 'win32')(
      'lowercases the downloaded files, then refuses a linux link path a Windows host cannot contain',
      () => {
        fs.writeFileSync(path.join(workshopDir, 'addons', 'Big.PBO'), 'x');

        expect(() => linkWorkshopMod({ ...base(), platform: 'linux' })).toThrow(
          expect.objectContaining({ statusCode: 400, errorCode: 'STORAGE_PATH_INVALID' }),
        );

        expect(fs.readdirSync(path.join(workshopDir, 'addons'))).toEqual(['big.pbo']);
        expect(fs.existsSync(path.join(installPath, '@CF'))).toBe(false);
      },
    );
  });

  describe('ModLinkError reason codes', () => {
    const base = () => ({ installPath, folderName: '@CF', workshopDir, workshopId: '1559212036' });
    const thrown = (args: ReturnType<typeof base>): unknown => {
      try {
        linkWorkshopMod(args);
      } catch (err) {
        return err;
      }
      return undefined;
    };

    it('throws a ModLinkError (a ServiceError) REAL_FOLDER_EXISTS with 409 MOD_ALREADY_INSTALLED for a real folder', () => {
      fs.mkdirSync(path.join(installPath, '@CF'));

      const err = thrown(base());

      expect(err).toBeInstanceOf(ModLinkError);
      expect(err).toBeInstanceOf(ServiceError);
      expect(err).toMatchObject({
        statusCode: 409,
        errorCode: 'MOD_ALREADY_INSTALLED',
        reasonCode: 'REAL_FOLDER_EXISTS',
      });
    });

    it('throws CONTENT_MISSING with 404 MOD_NOT_FOUND when the downloaded content is absent', () => {
      expect(
        thrown({ ...base(), workshopDir: path.join(tmpDir, 'workshop', 'nope') }),
      ).toMatchObject({
        statusCode: 404,
        errorCode: 'MOD_NOT_FOUND',
        reasonCode: 'CONTENT_MISSING',
      });
    });

    it('throws META_MISMATCH with 409 VALIDATION_FAILED when meta.cpp names another id', () => {
      fs.writeFileSync(path.join(workshopDir, 'meta.cpp'), 'publishedid = 9999999999;\n');
      expect(thrown(base())).toMatchObject({
        statusCode: 409,
        errorCode: 'VALIDATION_FAILED',
        reasonCode: 'META_MISMATCH',
      });
    });

    it('throws LINK_FAILED for an invalid folder name', () => {
      expect(thrown({ ...base(), folderName: 'CF' })).toMatchObject({
        statusCode: 400,
        errorCode: 'VALIDATION_FAILED',
        reasonCode: 'LINK_FAILED',
      });
    });

    it('throws LINK_FAILED for a missing install path', () => {
      expect(thrown({ ...base(), installPath: path.join(tmpDir, 'missing') })).toMatchObject({
        statusCode: 400,
        errorCode: 'STORAGE_PATH_INVALID',
        reasonCode: 'LINK_FAILED',
      });
    });
  });

  describe('normalizeLinuxModCase', () => {
    it('lowercases nested file and directory names', () => {
      // Own directory: the shared one already holds `addons`, which would collide with `Addons`.
      const mixedDir = path.join(tmpDir, 'mixed-case-mod');
      fs.mkdirSync(path.join(mixedDir, 'Addons', 'Sub'), { recursive: true });
      fs.writeFileSync(path.join(mixedDir, 'Addons', 'Sub', 'Data.PBO'), 'x');
      fs.writeFileSync(path.join(mixedDir, 'meta.cpp'), 'publishedid = 1;\n');

      normalizeLinuxModCase(mixedDir);

      expect(fs.readdirSync(mixedDir).sort()).toEqual(['addons', 'meta.cpp']);
      expect(fs.readdirSync(path.join(mixedDir, 'addons'))).toEqual(['sub']);
      expect(fs.readdirSync(path.join(mixedDir, 'addons', 'sub'))).toEqual(['data.pbo']);
    });

    it('refuses with 409 and renames nothing when two entries differ only by case', () => {
      // Case-insensitive filesystems cannot hold both names, so the listing is stubbed.
      const dirent = (name: string) => ({ name }) as fs.Dirent;
      const readdir = vi
        .spyOn(fs, 'readdirSync')
        .mockReturnValueOnce([dirent('a.pbo'), dirent('A.pbo')] as never);
      const rename = vi.spyOn(fs, 'renameSync');
      try {
        expect(() => normalizeLinuxModCase(workshopDir)).toThrow(
          expect.objectContaining({ statusCode: 409, errorCode: 'VALIDATION_FAILED' }),
        );
        expect(rename).not.toHaveBeenCalled();
      } finally {
        readdir.mockRestore();
        rename.mockRestore();
      }
    });

    it('does not rename or follow a symbolic link', () => {
      const outside = path.join(tmpDir, 'outside');
      fs.mkdirSync(path.join(outside, 'Inner'), { recursive: true });
      fs.symlinkSync(outside, path.join(workshopDir, 'Link'), 'junction');

      normalizeLinuxModCase(workshopDir);

      expect(fs.readdirSync(workshopDir)).toContain('Link');
      expect(fs.readdirSync(outside)).toEqual(['Inner']);
    });
  });

  describe('probeModInstallStatus', () => {
    const probe = (overrides: Partial<Parameters<typeof probeModInstallStatus>[0]> = {}) =>
      probeModInstallStatus({
        installPath,
        folderName: '@CF',
        enabled: true,
        loadTarget: 'client_server',
        ...overrides,
      });

    it('reports missing for an empty folder name or a relative install path', () => {
      expect(probe({ folderName: '  ' })).toBe('missing');
      expect(probe({ installPath: 'relative/server' })).toBe('missing');
    });

    it('reports missing when nothing exists at the mod path', () => {
      expect(probe()).toBe('missing');
    });

    it('reports a broken link when the link target was removed', () => {
      const target = path.join(tmpDir, 'gone');
      fs.mkdirSync(target);
      fs.symlinkSync(target, path.join(installPath, '@CF'), 'junction');
      fs.rmdirSync(target);

      expect(probe()).toBe('broken_link');
    });

    it('reports missing when the mod path is a regular file', () => {
      fs.writeFileSync(path.join(installPath, '@CF'), 'not a dir');

      expect(probe()).toBe('missing');
    });

    describe('with a mounted mod and tracked keys', () => {
      beforeEach(() => {
        fs.mkdirSync(path.join(installPath, '@CF'));
        fs.mkdirSync(path.join(installPath, 'keys'));
      });

      it('reports key_missing when an enabled client_server mod key is absent from keys/', () => {
        expect(probe({ trackedKeyNames: ['cf.bikey'] })).toBe('key_missing');
      });

      it('reports installed once every tracked key is in keys/', () => {
        fs.writeFileSync(path.join(installPath, 'keys', 'cf.bikey'), 'k');

        expect(probe({ trackedKeyNames: ['cf.bikey'] })).toBe('installed');
      });

      it('ignores absent keys for a disabled mod and for a server-only mod', () => {
        expect(probe({ enabled: false, trackedKeyNames: ['cf.bikey'] })).toBe('installed');
        expect(probe({ loadTarget: 'server', trackedKeyNames: ['cf.bikey'] })).toBe('installed');
        expect(probe({ trackedKeyNames: [] })).toBe('installed');
      });
    });
  });
});
