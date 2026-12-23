import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  backupRealModFolder,
  ModBackupError,
  probeModInstallStatus,
  restoreModFolderBackup,
} from './mod-link.service';

const NOW = new Date(2026, 11, 3, 4, 5, 6); // local time: 2026-12-03 04:05:06
const STAMP = '20261203-040506';

describe('mod-link.service backup and replace helpers', () => {
  let tmpDir: string;
  let installPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-backup-'));
    installPath = path.join(tmpDir, 'server');
    fs.mkdirSync(installPath, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const makeReal = (name = '@CF') => {
    const dir = path.join(installPath, name);
    fs.mkdirSync(path.join(dir, 'addons'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'addons', 'a.pbo'), 'data');
    return dir;
  };
  const probe = (overrides: Partial<Parameters<typeof probeModInstallStatus>[0]> = {}) =>
    probeModInstallStatus({
      installPath,
      folderName: '@CF',
      enabled: true,
      loadTarget: 'client_server',
      workshop: true,
      ...overrides,
    });
  const backupCode = (fn: () => unknown) => {
    try {
      fn();
    } catch (err) {
      return err instanceof ModBackupError ? err.reasonCode : `other:${String(err)}`;
    }
    return 'none';
  };

  describe('probeModInstallStatus workshop flag', () => {
    it('reports real_folder for a real directory of a Workshop mod', () => {
      makeReal();
      expect(probe()).toBe('real_folder');
    });

    it('reports installed for the same real directory when the flag is off', () => {
      makeReal();
      expect(probe({ workshop: false })).toBe('installed');
      expect(probe({ workshop: undefined })).toBe('installed');
    });

    it('reports real_folder ahead of key_missing', () => {
      makeReal();
      fs.mkdirSync(path.join(installPath, 'keys'));
      expect(probe({ trackedKeyNames: ['a.bikey'] })).toBe('real_folder');
    });

    it('does not report real_folder for a link', () => {
      const target = path.join(tmpDir, 'content');
      fs.mkdirSync(target);
      fs.symlinkSync(target, path.join(installPath, '@CF'), 'junction');
      expect(probe()).toBe('installed');
    });

    it('does not report real_folder for a missing path or a file', () => {
      expect(probe()).toBe('missing');
      fs.writeFileSync(path.join(installPath, '@CF'), 'x');
      expect(probe()).toBe('missing');
    });
  });

  describe('backupRealModFolder', () => {
    it('renames the folder to <folder>.bak-yyyymmdd-hhmmss and keeps its content', () => {
      makeReal();
      const result = backupRealModFolder({ installPath, folderName: '@CF', now: NOW });

      expect(result.backupName).toBe(`@CF.bak-${STAMP}`);
      expect(path.basename(result.linkPath)).toBe('@CF');
      expect(path.dirname(result.backupPath)).toBe(path.dirname(result.linkPath));
      expect(fs.existsSync(result.linkPath)).toBe(false);
      expect(fs.readFileSync(path.join(result.backupPath, 'addons', 'a.pbo'), 'utf8')).toBe('data');
      expect(fs.readdirSync(installPath)).toEqual([`@CF.bak-${STAMP}`]);
    });

    it('uses only digits and dashes in the timestamp and pads single digits', () => {
      makeReal();
      const { backupName } = backupRealModFolder({
        installPath,
        folderName: '@CF',
        now: new Date(2026, 0, 2, 3, 4, 5),
      });
      expect(backupName).toMatch(/^@CF\.bak-[0-9-]+$/);
      expect(backupName).toBe('@CF.bak-20260102-030405');
    });

    it('appends -2 when the backup name exists and never touches the existing backup', () => {
      makeReal();
      const existing = path.join(installPath, `@CF.bak-${STAMP}`);
      fs.mkdirSync(existing);
      fs.writeFileSync(path.join(existing, 'keep.txt'), 'old');

      const { backupName } = backupRealModFolder({ installPath, folderName: '@CF', now: NOW });

      expect(backupName).toBe(`@CF.bak-${STAMP}-2`);
      expect(fs.readFileSync(path.join(existing, 'keep.txt'), 'utf8')).toBe('old');
    });

    it('uses -99 as the last name and then fails with BACKUP_FAILED without renaming', () => {
      makeReal();
      fs.mkdirSync(path.join(installPath, `@CF.bak-${STAMP}`));
      for (let i = 2; i <= 98; i++) fs.mkdirSync(path.join(installPath, `@CF.bak-${STAMP}-${i}`));

      expect(backupRealModFolder({ installPath, folderName: '@CF', now: NOW }).backupName).toBe(
        `@CF.bak-${STAMP}-99`,
      );

      makeReal();
      expect(
        backupCode(() => backupRealModFolder({ installPath, folderName: '@CF', now: NOW })),
      ).toBe('BACKUP_FAILED');
      expect(fs.existsSync(path.join(installPath, '@CF', 'addons', 'a.pbo'))).toBe(true);
      expect(fs.existsSync(path.join(installPath, `@CF.bak-${STAMP}-100`))).toBe(false);
    });

    it('reports BACKUP_FAILED when the rename throws and leaves the folder in place', () => {
      makeReal();
      vi.spyOn(fs, 'renameSync').mockImplementation(() => {
        throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
      });

      expect(
        backupCode(() => backupRealModFolder({ installPath, folderName: '@CF', now: NOW })),
      ).toBe('BACKUP_FAILED');
      vi.restoreAllMocks();
      expect(fs.existsSync(path.join(installPath, '@CF', 'addons'))).toBe(true);
    });

    it.each(['@CF/../x', '..', '@a;b', 'CF', '@', '@a\\b', '@..\\x'])(
      'refuses the invalid name %j with STORAGE_PATH_INVALID and renames nothing',
      folderName => {
        makeReal();
        fs.mkdirSync(path.join(tmpDir, 'outside'));
        const rename = vi.spyOn(fs, 'renameSync');

        expect(backupCode(() => backupRealModFolder({ installPath, folderName, now: NOW }))).toBe(
          'STORAGE_PATH_INVALID',
        );
        expect(rename).not.toHaveBeenCalled();
      },
    );

    it('refuses a missing install path with STORAGE_PATH_INVALID', () => {
      const rename = vi.spyOn(fs, 'renameSync');
      expect(
        backupCode(() =>
          backupRealModFolder({ installPath: path.join(tmpDir, 'nope'), folderName: '@CF' }),
        ),
      ).toBe('STORAGE_PATH_INVALID');
      expect(rename).not.toHaveBeenCalled();
    });

    it('refuses a link, a file and a missing folder with NOT_A_REAL_FOLDER', () => {
      const target = path.join(tmpDir, 'content');
      fs.mkdirSync(target);
      fs.symlinkSync(target, path.join(installPath, '@Link'), 'junction');
      fs.writeFileSync(path.join(installPath, '@File'), 'x');
      const rename = vi.spyOn(fs, 'renameSync');

      for (const folderName of ['@Link', '@File', '@Gone']) {
        expect(backupCode(() => backupRealModFolder({ installPath, folderName, now: NOW }))).toBe(
          'NOT_A_REAL_FOLDER',
        );
      }
      expect(rename).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(target))).toBe(true);
    });

    it('trims the folder name', () => {
      makeReal();
      expect(backupRealModFolder({ installPath, folderName: ' @CF ', now: NOW }).backupName).toBe(
        `@CF.bak-${STAMP}`,
      );
    });

    it('never deletes: no rm or unlink call is made', () => {
      makeReal();
      const rm = vi.spyOn(fs, 'rmSync');
      const rmdir = vi.spyOn(fs, 'rmdirSync');
      const unlink = vi.spyOn(fs, 'unlinkSync');
      backupRealModFolder({ installPath, folderName: '@CF', now: NOW });
      expect(rm).not.toHaveBeenCalled();
      expect(rmdir).not.toHaveBeenCalled();
      expect(unlink).not.toHaveBeenCalled();
    });
  });

  describe('restoreModFolderBackup', () => {
    it('renames the backup back when the link path is absent', () => {
      makeReal();
      const { linkPath, backupPath } = backupRealModFolder({
        installPath,
        folderName: '@CF',
        now: NOW,
      });

      restoreModFolderBackup(linkPath, backupPath);

      expect(fs.existsSync(path.join(linkPath, 'addons', 'a.pbo'))).toBe(true);
      expect(fs.existsSync(backupPath)).toBe(false);
    });

    it('refuses when the link path exists and changes nothing', () => {
      makeReal();
      const { linkPath, backupPath } = backupRealModFolder({
        installPath,
        folderName: '@CF',
        now: NOW,
      });
      fs.mkdirSync(linkPath);
      const rename = vi.spyOn(fs, 'renameSync');

      expect(backupCode(() => restoreModFolderBackup(linkPath, backupPath))).toBe('BACKUP_FAILED');
      expect(rename).not.toHaveBeenCalled();
      expect(fs.existsSync(backupPath)).toBe(true);
    });

    it('refuses when the backup is missing or a file', () => {
      const linkPath = path.join(installPath, '@CF');
      const backupPath = path.join(installPath, '@CF.bak-x');
      expect(backupCode(() => restoreModFolderBackup(linkPath, backupPath))).toBe('BACKUP_FAILED');
      fs.writeFileSync(backupPath, 'x');
      expect(backupCode(() => restoreModFolderBackup(linkPath, backupPath))).toBe('BACKUP_FAILED');
    });

    it('names the backup in the error when the rename back fails', () => {
      makeReal();
      const { linkPath, backupPath } = backupRealModFolder({
        installPath,
        folderName: '@CF',
        now: NOW,
      });
      vi.spyOn(fs, 'renameSync').mockImplementation(() => {
        throw new Error('EPERM');
      });

      expect(() => restoreModFolderBackup(linkPath, backupPath)).toThrow(
        new RegExp(`@CF\\.bak-${STAMP}`),
      );
    });
  });
});
