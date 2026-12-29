import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { modFolderNameSchema, type ModLoadTarget } from '@aegis/api-contracts';

import { type FolderedMod, resolveModFolders, safeModFolderName } from './mod-folders';

const mod = (
  folderName: string,
  workshopId: string | null,
  overrides: Partial<FolderedMod> = {},
): FolderedMod => ({
  name: folderName.slice(1),
  workshopId,
  folderName,
  enabled: true,
  loadTarget: 'client_server' as ModLoadTarget,
  loadOrder: 1,
  ...overrides,
});

describe('safeModFolderName', () => {
  it.each([
    ['Alpha Framework', '@Alpha-Framework'],
    ['MMG - Example Gear', '@MMG-Example-Gear'],
    ['Alpha/Beta\\Gamma', '@Alpha-Beta-Gamma'],
    ['Alpha (v2.1)! & [Beta];', '@Alpha-v21-Beta'],
    ['Alpha_Tools 2', '@Alpha_Tools-2'],
    ['@Alpha', '@Alpha'],
    ['Зона Отчуждения', '@Зона-Отчуждения'],
    ['Éclair 装备', '@Éclair-装备'],
    ['..\\..\\Alpha', '@-Alpha'],
  ])('turns %j into %j', (title, expected) => {
    expect(safeModFolderName(title)).toBe(expected);
  });

  it.each(['', '   ', '!!!', '---', '___', ' - / \\ ', '@@;;..'])(
    'suggests nothing for %j, which has no letter or digit',
    title => {
      expect(safeModFolderName(title)).toBeNull();
    },
  );

  it('cuts a long title to a name the folder schema accepts', () => {
    const name = safeModFolderName('A'.repeat(300));

    expect(name).toHaveLength(128);
    expect(modFolderNameSchema.safeParse(name).success).toBe(true);
  });
});

describe('resolveModFolders', () => {
  let installPath: string;

  const addFolder = (folder: string, workshopId?: string) => {
    fs.mkdirSync(path.join(installPath, folder));
    if (workshopId) {
      fs.writeFileSync(
        path.join(installPath, folder, 'meta.cpp'),
        `protocol = 1;\npublishedid = ${workshopId};\n`,
      );
    }
  };

  const resolve = (...mods: FolderedMod[]) => {
    const result = resolveModFolders(installPath, mods);
    return { folders: result.mods.map(m => m.folderName), problem: result.problem };
  };

  const details = (...mods: FolderedMod[]) =>
    resolveModFolders(installPath, mods).details.join('\n');

  beforeEach(() => {
    installPath = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-resolve-')));
  });

  afterEach(() => {
    fs.rmSync(installPath, { recursive: true, force: true });
  });

  describe('saved folder', () => {
    it('keeps a saved folder whose meta.cpp ID matches, even if another folder looks safer', () => {
      addFolder('@My Alpha', '100');
      addFolder('@My-Alpha', '100');

      expect(resolve(mod('@My Alpha', '100'))).toEqual({ folders: ['@My Alpha'], problem: null });
    });

    it('keeps a saved folder that has no meta.cpp', () => {
      addFolder('@Alpha');
      addFolder('@Other', '100');

      expect(resolve(mod('@Alpha', '100'))).toEqual({ folders: ['@Alpha'], problem: null });
    });

    it('keeps a saved folder when the mod has no Workshop ID', () => {
      addFolder('@Alpha', '999');

      expect(resolve(mod('@Alpha', null))).toEqual({ folders: ['@Alpha'], problem: null });
    });
  });

  describe('Workshop ID match', () => {
    it('takes the folder with the mod ID when the saved folder belongs to another item', () => {
      addFolder('@Alpha', '999');
      addFolder('@Renamed', '100');

      expect(resolve(mod('@Alpha', '100'))).toEqual({ folders: ['@Renamed'], problem: null });
    });

    it('prefers the ID match over a folder with the safe name', () => {
      addFolder('@Alpha-Framework');
      addFolder('@af', '100');

      expect(resolve(mod('@Alpha Framework', '100')).folders).toEqual(['@af']);
    });

    it('picks the safe-named folder when several carry the ID', () => {
      addFolder('@AAA-Copy', '100');
      addFolder('@Alpha-Framework', '100');

      expect(resolve(mod('@Alpha Framework', '100'))).toEqual({
        folders: ['@Alpha-Framework'],
        problem: null,
      });
    });

    it('blocks and names the folders when several carry the ID and none is safe-named', () => {
      addFolder('@CopyOne', '100');
      addFolder('@CopyTwo', '100');

      const problem = details(mod('@Alpha Framework', '100'));

      expect(problem).toContain('Alpha Framework');
      expect(problem).toContain('@CopyOne');
      expect(problem).toContain('@CopyTwo');
    });
  });

  describe('safe name match', () => {
    it('takes the safe-named folder without meta.cpp when no folder has the ID', () => {
      addFolder('@Alpha-Framework');

      expect(resolve(mod('@Alpha Framework', '100'))).toEqual({
        folders: ['@Alpha-Framework'],
        problem: null,
      });
    });

    it('matches the safe name of the mod title when the saved folder name is unrelated', () => {
      addFolder('@MMG-Example-Gear');

      const result = resolve(mod('@old', null, { name: 'MMG - Example Gear' }));

      expect(result.folders).toEqual(['@MMG-Example-Gear']);
    });

    it('never takes a safe-named folder that belongs to another Workshop item', () => {
      addFolder('@Alpha-Framework', '999');

      expect(details(mod('@Alpha Framework', '100'))).toContain('Alpha Framework');
    });
  });

  describe('blocked start', () => {
    it.each([
      [['@Lost One'], '1 problem.'],
      [['@Lost One', '@Lost Two'], '2 problems.'],
    ])(
      'counts the problems of %j and points to the Mods page without naming mods',
      (folders, count) => {
        const result = resolveModFolders(
          installPath,
          folders.map((folder, i) => mod(folder, String(i + 1))),
        );

        expect(result.problem).toContain(count);
        expect(result.problem).toContain('Mods page');
        expect(result.problem).not.toContain('Lost');
        expect(result.details).toEqual(
          folders.map(folder => expect.stringContaining(`"${folder.slice(1)}"`)),
        );
      },
    );

    it('names every enabled mod that has no folder', () => {
      addFolder('@Present', '1');

      const problem = details(
        mod('@Present', '1'),
        mod('@Lost One', '2'),
        mod('@Lost Two', '3', { loadTarget: 'server_only' }),
      );

      expect(problem).toContain('"Lost One"');
      expect(problem).toContain('"Lost Two"');
      expect(problem).not.toContain('"Present"');
    });

    it('blocks an enabled mod saved with an empty folder name and no matching folder', () => {
      expect(details(mod('', '100', { name: '!!!' }))).toContain('"!!!"');
    });

    it('blocks when a file, not a folder, has the saved name', () => {
      fs.writeFileSync(path.join(installPath, '@Alpha'), '');

      expect(details(mod('@Alpha', '100'))).toContain('"Alpha"');
    });

    it('blocks two enabled mods that would load the same folder', () => {
      addFolder('@Alpha');

      const problem = details(
        mod('@Alpha', null, { name: 'First' }),
        mod('@Alpha ', null, { name: 'Second' }),
      );

      expect(problem).toContain('"First"');
      expect(problem).toContain('"Second"');
    });

    it('ignores disabled and client-optional mods', () => {
      const result = resolve(
        mod('@Off', '1', { enabled: false }),
        mod('@Client Only', '2', { loadTarget: 'client_optional' }),
      );

      expect(result).toEqual({ folders: ['@Off', '@Client Only'], problem: null });
    });
  });

  it('reports no problem and no details for an install path that cannot be read', () => {
    const result = resolveModFolders('relative/path', [mod('@Alpha', '100')]);

    expect(result).toMatchObject({ problem: null, details: [] });
  });

  it('does not take a dangling junction or symlink as a mod folder', () => {
    fs.symlinkSync(path.join(installPath, 'gone'), path.join(installPath, '@Alpha'), 'junction');

    expect(details(mod('@Alpha', '100'))).toContain('"Alpha"');
  });

  it('accepts a junction or symlink mod folder and leaves the disk as it was', () => {
    const target = path.join(installPath, 'workshop-content');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'meta.cpp'), 'publishedid = 100;\n');
    fs.symlinkSync(target, path.join(installPath, '@Alpha-Framework'), 'junction');
    const before = fs.readdirSync(installPath, { recursive: true }).map(String).sort();

    const result = resolve(mod('@Alpha Framework', '100'));

    expect(result).toEqual({ folders: ['@Alpha-Framework'], problem: null });
    expect(fs.readdirSync(installPath, { recursive: true }).map(String).sort()).toEqual(before);
    expect(fs.lstatSync(path.join(installPath, '@Alpha-Framework')).isSymbolicLink()).toBe(true);
  });
});
