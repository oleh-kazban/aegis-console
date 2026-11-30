import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { clearSteamSessionFiles, getSteamSessionDirs, hasSteamSession } from './steam-session-dir';

describe('steam-session-dir (AC-7, AC-8)', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-session-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('getSteamSessionDirs', () => {
    it.each(['win32', 'linux', 'darwin'] as const)(
      'returns only the folder of the binary file on %s, with no home-folder candidates',
      platform => {
        const binary = path.join(dir, 'steamcmd.exe');
        fs.writeFileSync(binary, '');
        expect(getSteamSessionDirs(binary, platform)).toEqual([dir]);
      },
    );

    it('returns no folder when the path is a directory (no steamcmd.exe or steamcmd.sh inside)', () => {
      const sub = path.join(dir, 'steamcmd');
      fs.mkdirSync(sub);
      expect(getSteamSessionDirs(sub, 'win32')).toEqual([]);
      expect(getSteamSessionDirs(sub, 'linux')).toEqual([]);
    });

    it('returns no folder when the path does not exist', () => {
      expect(getSteamSessionDirs(path.join(dir, 'missing', 'steamcmd.exe'), 'win32')).toEqual([]);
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

    it('is false for an empty folder', () => {
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false for no folders', () => {
      expect(hasSteamSession([], USER)).toBe(false);
    });

    it('is false for a folder that does not exist', () => {
      expect(hasSteamSession([path.join(dir, 'missing')], USER)).toBe(false);
    });

    it('is true when an ssfn file exists, whatever the user name', () => {
      fs.writeFileSync(path.join(dir, 'ssfn123456'), 'x');
      expect(hasSteamSession([dir], USER)).toBe(true);
      expect(hasSteamSession([dir], 'someone_else')).toBe(true);
    });

    it('is true when config.vdf lists the user under Accounts', () => {
      writeVdf(dir, vdf(account(USER)));
      expect(hasSteamSession([dir], USER)).toBe(true);
    });

    it('is true when config.vdf lists the user among several accounts', () => {
      writeVdf(dir, vdf(account('first') + account(USER) + account('last')));
      expect(hasSteamSession([dir], USER)).toBe(true);
    });

    it('compares the account name ignoring case', () => {
      writeVdf(dir, vdf(account('Operator')));
      expect(hasSteamSession([dir], 'OPERATOR')).toBe(true);
      expect(hasSteamSession([dir], 'operator')).toBe(true);
    });

    it('is false when config.vdf exists but lists no accounts', () => {
      writeVdf(dir, vdf(''));
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false when config.vdf lists only other accounts', () => {
      writeVdf(dir, vdf(account('someone_else')));
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false when the user name appears outside the Accounts block', () => {
      writeVdf(dir, vdf(account('someone_else'), `\t\t\t\t"LastUser"\t\t"${USER}"\n`));
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('does not match a longer account name that contains the user name', () => {
      writeVdf(dir, vdf(account('operator2')));
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('treats regex characters in the user name literally', () => {
      writeVdf(dir, vdf(account('axb')));
      expect(hasSteamSession([dir], 'a.b')).toBe(false);
      writeVdf(dir, vdf(account('a.b')));
      expect(hasSteamSession([dir], 'a.b')).toBe(true);
    });

    it('is false for a config.vdf with unrelated content', () => {
      writeVdf(dir, 'x');
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('is false when only unrelated files exist', () => {
      fs.writeFileSync(path.join(dir, 'other.txt'), 'x');
      fs.mkdirSync(path.join(dir, 'config'));
      fs.writeFileSync(path.join(dir, 'config', 'other.vdf'), 'x');
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('checks every folder in the list', () => {
      const second = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-session-b-'));
      try {
        writeVdf(second, vdf(account(USER)));
        expect(hasSteamSession([dir, second], USER)).toBe(true);
      } finally {
        fs.rmSync(second, { recursive: true, force: true });
      }
    });

    it('treats a read error as false', () => {
      // a directory named config.vdf cannot be read as a file
      fs.mkdirSync(path.join(dir, 'config', 'config.vdf'), { recursive: true });
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('ignores a directory named ssfn*', () => {
      fs.mkdirSync(path.join(dir, 'ssfn-folder'));
      expect(hasSteamSession([dir], USER)).toBe(false);
    });

    it('treats an unreadable folder as false', () => {
      const notADir = path.join(dir, 'file.txt');
      fs.writeFileSync(notADir, 'x');
      expect(hasSteamSession([notADir], USER)).toBe(false);
    });
  });

  describe('clearSteamSessionFiles', () => {
    it('removes ssfn files, config.vdf and config.vdf.bak and leaves the rest', () => {
      fs.writeFileSync(path.join(dir, 'ssfn1'), 'x');
      fs.writeFileSync(path.join(dir, 'ssfn987654321'), 'x');
      fs.writeFileSync(path.join(dir, 'other.txt'), 'x');
      fs.mkdirSync(path.join(dir, 'config'));
      fs.writeFileSync(path.join(dir, 'config', 'config.vdf'), 'x');
      fs.writeFileSync(path.join(dir, 'config', 'config.vdf.bak'), 'x');
      fs.writeFileSync(path.join(dir, 'config', 'keep.vdf'), 'x');

      expect(clearSteamSessionFiles([dir])).toBe(4);

      expect(fs.existsSync(path.join(dir, 'ssfn1'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'ssfn987654321'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'config', 'config.vdf'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'config', 'config.vdf.bak'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'other.txt'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'config', 'keep.vdf'))).toBe(true);
    });

    it('returns 0 for a folder that does not exist', () => {
      expect(clearSteamSessionFiles([path.join(dir, 'missing')])).toBe(0);
    });

    it('returns 0 for no folders', () => {
      expect(clearSteamSessionFiles([])).toBe(0);
    });

    it('does not remove an ssfn folder or anything inside it', () => {
      fs.mkdirSync(path.join(dir, 'ssfn-dir'));
      fs.writeFileSync(path.join(dir, 'ssfn-dir', 'inner.txt'), 'x');

      expect(clearSteamSessionFiles([dir])).toBe(0);
      expect(fs.existsSync(path.join(dir, 'ssfn-dir', 'inner.txt'))).toBe(true);
    });

    it('clears every folder in the list and sums the count', () => {
      const second = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-steam-session-b-'));
      try {
        fs.writeFileSync(path.join(dir, 'ssfn1'), 'x');
        fs.writeFileSync(path.join(second, 'ssfn2'), 'x');
        expect(clearSteamSessionFiles([dir, second])).toBe(2);
        expect(fs.existsSync(path.join(second, 'ssfn2'))).toBe(false);
      } finally {
        fs.rmSync(second, { recursive: true, force: true });
      }
    });

    it('throws on a filesystem error', () => {
      // a directory named config.vdf cannot be unlinked
      fs.mkdirSync(path.join(dir, 'config', 'config.vdf'), { recursive: true });
      expect(() => clearSteamSessionFiles([dir])).toThrow();
    });
  });
});
