import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearSteamSessionFiles, getSteamSessionDirs, hasSteamSession } from './steam-session-dir';

const HOST_PLATFORM = process.platform;

describe('steam-session-dir (AC-7, AC-8)', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-session-'));
    // Calls without a platform argument follow the Windows (binary-folder) rule on any host.
    Object.defineProperty(process, 'platform', { value: 'win32' });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: HOST_PLATFORM });
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('getSteamSessionDirs', () => {
    it.each(['win32', 'darwin'] as const)(
      'returns only the folder of the binary file on %s, with no home-folder candidates',
      async platform => {
        const binary = path.join(dir, 'steamcmd.exe');
        fs.writeFileSync(binary, '');
        expect(await getSteamSessionDirs(binary, platform)).toEqual([dir]);
      },
    );

    it('returns only the Steam folder inside the binary folder on linux, never the user home', async () => {
      const home = path.join(dir, 'home');
      fs.mkdirSync(path.join(home, 'Steam'), { recursive: true });
      const binary = path.join(dir, 'steamcmd', 'steamcmd.sh');
      fs.mkdirSync(path.dirname(binary));
      fs.writeFileSync(binary, '');
      vi.spyOn(os, 'homedir').mockReturnValue(home);

      const dirs = await getSteamSessionDirs(binary, 'linux');

      expect(dirs).toEqual([path.join(dir, 'steamcmd', 'Steam')]);
      expect(dirs).not.toContain(path.join(home, 'Steam'));
    });

    it('returns no folder when the path is a directory (no steamcmd.exe or steamcmd.sh inside)', async () => {
      const sub = path.join(dir, 'steamcmd');
      fs.mkdirSync(sub);
      expect(await getSteamSessionDirs(sub, 'win32')).toEqual([]);
      expect(await getSteamSessionDirs(sub, 'linux')).toEqual([]);
    });

    it('returns no folder when the path does not exist', async () => {
      expect(await getSteamSessionDirs(path.join(dir, 'missing', 'steamcmd.exe'), 'win32')).toEqual(
        [],
      );
    });

    it('returns no folder on linux when the binary path does not exist', async () => {
      expect(await getSteamSessionDirs(path.join(dir, 'missing', 'steamcmd.sh'), 'linux')).toEqual(
        [],
      );
    });
  });

  describe('hasSteamSession', () => {
    const USER = 'operator';

    const vdf = (accountsBody: string, extra = '') =>
      `"InstallConfigStore"\n{\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n\t\t\t"Steam"\n\t\t\t{\n${extra}\t\t\t\t"Accounts"\n\t\t\t\t{\n${accountsBody}\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n`;
    const account = (name: string) =>
      `\t\t\t\t\t"${name}"\n\t\t\t\t\t{\n\t\t\t\t\t\t"SteamID"\t\t"7656"\n\t\t\t\t\t}\n`;
    const writeVdf = (target: string, content: string) => {
      fs.mkdirSync(path.join(target, 'config'), { recursive: true });
      fs.writeFileSync(path.join(target, 'config', 'config.vdf'), content);
    };

    it('is false for an empty folder', async () => {
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false for no folders', async () => {
      expect(await hasSteamSession([], USER)).toBe(false);
    });

    it('is false for a folder that does not exist', async () => {
      expect(await hasSteamSession([path.join(dir, 'missing')], USER)).toBe(false);
    });

    it('is true when an ssfn file exists, whatever the user name', async () => {
      fs.writeFileSync(path.join(dir, 'ssfn123456'), 'x');
      expect(await hasSteamSession([dir], USER)).toBe(true);
      expect(await hasSteamSession([dir], 'someone_else')).toBe(true);
    });

    it('is true when config.vdf lists the user under Accounts', async () => {
      writeVdf(dir, vdf(account(USER)));
      expect(await hasSteamSession([dir], USER)).toBe(true);
    });

    it('is true when config.vdf lists the user among several accounts', async () => {
      writeVdf(dir, vdf(account('first') + account(USER) + account('last')));
      expect(await hasSteamSession([dir], USER)).toBe(true);
    });

    it('compares the account name ignoring case', async () => {
      writeVdf(dir, vdf(account('Operator')));
      expect(await hasSteamSession([dir], 'OPERATOR')).toBe(true);
      expect(await hasSteamSession([dir], 'operator')).toBe(true);
    });

    it('is false when config.vdf exists but lists no accounts', async () => {
      writeVdf(dir, vdf(''));
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false when config.vdf lists only other accounts', async () => {
      writeVdf(dir, vdf(account('someone_else')));
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false when the user name appears outside the Accounts block', async () => {
      writeVdf(dir, vdf(account('someone_else'), `\t\t\t\t"LastUser"\t\t"${USER}"\n`));
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('does not match a longer account name that contains the user name', async () => {
      writeVdf(dir, vdf(account('operator2')));
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('treats regex characters in the user name literally', async () => {
      writeVdf(dir, vdf(account('axb')));
      expect(await hasSteamSession([dir], 'a.b')).toBe(false);
      writeVdf(dir, vdf(account('a.b')));
      expect(await hasSteamSession([dir], 'a.b')).toBe(true);
    });

    it('is false for a config.vdf with unrelated content', async () => {
      writeVdf(dir, 'x');
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false when only unrelated files exist', async () => {
      fs.writeFileSync(path.join(dir, 'other.txt'), 'x');
      fs.mkdirSync(path.join(dir, 'config'));
      fs.writeFileSync(path.join(dir, 'config', 'other.vdf'), 'x');
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('checks every folder in the list', async () => {
      const second = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-session-b-'));
      try {
        writeVdf(second, vdf(account(USER)));
        expect(await hasSteamSession([dir, second], USER)).toBe(true);
      } finally {
        fs.rmSync(second, { recursive: true, force: true });
      }
    });

    it('treats a read error as false', async () => {
      // a directory named config.vdf cannot be read as a file
      fs.mkdirSync(path.join(dir, 'config', 'config.vdf'), { recursive: true });
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('ignores a directory named ssfn*', async () => {
      fs.mkdirSync(path.join(dir, 'ssfn-folder'));
      expect(await hasSteamSession([dir], USER)).toBe(false);
    });

    it('treats an unreadable folder as false', async () => {
      const notADir = path.join(dir, 'file.txt');
      fs.writeFileSync(notADir, 'x');
      expect(await hasSteamSession([notADir], USER)).toBe(false);
    });
  });

  describe('clearSteamSessionFiles', () => {
    it('removes ssfn files, config.vdf and config.vdf.bak and leaves the rest', async () => {
      fs.writeFileSync(path.join(dir, 'ssfn1'), 'x');
      fs.writeFileSync(path.join(dir, 'ssfn987654321'), 'x');
      fs.writeFileSync(path.join(dir, 'other.txt'), 'x');
      fs.mkdirSync(path.join(dir, 'config'));
      fs.writeFileSync(path.join(dir, 'config', 'config.vdf'), 'x');
      fs.writeFileSync(path.join(dir, 'config', 'config.vdf.bak'), 'x');
      fs.writeFileSync(path.join(dir, 'config', 'keep.vdf'), 'x');

      expect(await clearSteamSessionFiles([dir])).toBe(4);

      expect(fs.existsSync(path.join(dir, 'ssfn1'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'ssfn987654321'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'config', 'config.vdf'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'config', 'config.vdf.bak'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'other.txt'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'config', 'keep.vdf'))).toBe(true);
    });

    it('returns 0 for a folder that does not exist', async () => {
      expect(await clearSteamSessionFiles([path.join(dir, 'missing')])).toBe(0);
    });

    it('returns 0 for no folders', async () => {
      expect(await clearSteamSessionFiles([])).toBe(0);
    });

    it('does not remove an ssfn folder or anything inside it', async () => {
      fs.mkdirSync(path.join(dir, 'ssfn-dir'));
      fs.writeFileSync(path.join(dir, 'ssfn-dir', 'inner.txt'), 'x');

      expect(await clearSteamSessionFiles([dir])).toBe(0);
      expect(fs.existsSync(path.join(dir, 'ssfn-dir', 'inner.txt'))).toBe(true);
    });

    it('clears every folder in the list and sums the count', async () => {
      const second = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-session-b-'));
      try {
        fs.writeFileSync(path.join(dir, 'ssfn1'), 'x');
        fs.writeFileSync(path.join(second, 'ssfn2'), 'x');
        expect(await clearSteamSessionFiles([dir, second])).toBe(2);
        expect(fs.existsSync(path.join(second, 'ssfn2'))).toBe(false);
      } finally {
        fs.rmSync(second, { recursive: true, force: true });
      }
    });

    it('throws on a filesystem error', async () => {
      // a directory named config.vdf cannot be unlinked
      fs.mkdirSync(path.join(dir, 'config', 'config.vdf'), { recursive: true });
      await expect(clearSteamSessionFiles([dir])).rejects.toThrow();
    });

    it('rejects, not throws synchronously, when the filesystem fails', async () => {
      fs.writeFileSync(path.join(dir, 'ssfn1'), 'x');
      vi.spyOn(fs.promises, 'unlink').mockRejectedValue(new Error('EBUSY: locked'));

      const pending = clearSteamSessionFiles([dir]);

      await expect(pending).rejects.toThrow('EBUSY: locked');
      expect(fs.existsSync(path.join(dir, 'ssfn1'))).toBe(true);
    });
  });

  describe('async filesystem API (R-CATCH-2)', () => {
    it('returns a promise from every function', async () => {
      const results = [
        getSteamSessionDirs(path.join(dir, 'missing.exe')),
        hasSteamSession([dir], 'operator'),
        clearSteamSessionFiles([dir]),
      ];

      for (const result of results) {
        expect(result).toBeInstanceOf(Promise);
      }
      await Promise.all(results);
    });

    it('finds the session folder through fs.promises.stat', async () => {
      const binary = path.join(dir, 'steamcmd.exe');
      fs.writeFileSync(binary, '');
      const stat = vi.spyOn(fs.promises, 'stat');

      expect(await getSteamSessionDirs(binary)).toEqual([dir]);
      expect(stat).toHaveBeenCalledWith(binary);
    });

    it('returns no folder when fs.promises.stat rejects', async () => {
      vi.spyOn(fs.promises, 'stat').mockRejectedValue(new Error('EIO'));

      expect(await getSteamSessionDirs(path.join(dir, 'steamcmd.exe'))).toEqual([]);
    });

    it('reads the folder and config.vdf through fs.promises', async () => {
      fs.mkdirSync(path.join(dir, 'config'));
      fs.writeFileSync(path.join(dir, 'config', 'config.vdf'), 'x');
      const readdir = vi.spyOn(fs.promises, 'readdir');
      const readFile = vi.spyOn(fs.promises, 'readFile');

      await hasSteamSession([dir], 'operator');

      expect(readdir).toHaveBeenCalledTimes(1);
      expect(readFile).toHaveBeenCalledTimes(1);
    });

    it('treats a rejected fs.promises.readdir as no session', async () => {
      vi.spyOn(fs.promises, 'readdir').mockRejectedValue(new Error('EACCES'));

      expect(await hasSteamSession([dir], 'operator')).toBe(false);
    });

    it('removes the files through fs.promises.unlink', async () => {
      fs.writeFileSync(path.join(dir, 'ssfn1'), 'x');
      const unlink = vi.spyOn(fs.promises, 'unlink');

      expect(await clearSteamSessionFiles([dir])).toBe(1);
      expect(unlink).toHaveBeenCalledWith(path.join(dir, 'ssfn1'));
    });
  });
});
