import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ModuleManifest } from '@aegis/module-api';

import { type FolderedMod, resolveModFolders } from '../server/mod-folders';

import { writeAddon, writeFileAt } from './__fixtures__/module-server';
import { detectModules } from './module-detection';

const AI: ModuleManifest = {
  id: 'expansion-ai',
  name: { 'en-US': 'Expansion AI', 'uk-UA': 'Expansion AI' },
  requires: { addons: ['ai_scripts.pbo'] },
  mapLayerIds: [],
};

function mod(folderName: string, over: Partial<FolderedMod> = {}): FolderedMod {
  return {
    name: folderName || 'Unnamed',
    workshopId: null,
    folderName,
    enabled: true,
    loadTarget: 'client_server',
    loadOrder: 0,
    ...over,
  };
}

describe('detectModules', () => {
  let root: string;
  let install: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'aegis-detect-'));
    install = path.join(root, 'server');
    mkdirSync(install);
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const detect = (mods: FolderedMod[], installPath = install) => [
    ...detectModules(installPath, mods, [AI]),
  ];

  it.each(['client_server', 'server_only'] as const)(
    'detects the addon file of an enabled %s mod',
    loadTarget => {
      writeAddon(install, '@Expansion');

      expect(detect([mod('@Expansion', { loadTarget })])).toEqual(['expansion-ai']);
    },
  );

  it.each([
    ['Addons', 'ai_scripts.pbo'],
    ['addons', 'AI_Scripts.PBO'],
  ])('matches %s/%s without regard to case', (addons, file) => {
    writeAddon(install, '@Expansion', file, addons);

    expect(detect([mod('@Expansion')])).toEqual(['expansion-ai']);
  });

  it('detects in the folder server start resolves after a rename', () => {
    writeAddon(install, '@Renamed');
    writeFileAt(install, '@Renamed/meta.cpp', 'publishedid = 2792982069;\n');

    expect(detect([mod('@Old', { workshopId: '2792982069' })])).toEqual(['expansion-ai']);
  });

  it.each([
    ['disabled', { enabled: false }],
    ['client-optional', { loadTarget: 'client_optional' as const }],
  ])('ignores a %s mod', (_name, over) => {
    writeAddon(install, '@Expansion');

    expect(detect([mod('@Expansion', over)])).toEqual([]);
  });

  it('detects nothing with an empty mod list', () => {
    writeAddon(install, '@Expansion');

    expect(detect([])).toEqual([]);
  });

  it('detects nothing when the mod folder, addon folder or addon file is missing', () => {
    writeFileAt(install, '@NoAddons/readme.txt');
    writeFileAt(install, '@OtherFile/addons/ai_scripts.pbo.bak');
    writeFileAt(install, '@AddonsIsAFile/addons');

    expect(
      detect([mod('@Missing'), mod('@NoAddons'), mod('@OtherFile'), mod('@AddonsIsAFile')]),
    ).toEqual([]);
  });

  it('never matches the game addons folder for an entry without a folder name', () => {
    writeAddon(install, '.');

    expect(detect([mod(''), mod('   ')])).toEqual([]);
  });

  it('ignores an entry without a folder name even when start would find its folder', () => {
    writeAddon(install, '@X');
    writeFileAt(install, '@X/meta.cpp', 'publishedid = 2792982069;\n');
    const entry = mod('', { name: 'X', workshopId: '2792982069' });
    // The premise: without the rule, resolution would hand detection the folder.
    expect(resolveModFolders(install, [entry]).mods[0]?.folderName).toBe('@X');

    expect(detect([entry])).toEqual([]);
  });

  it.each(['plain', '../@Outside', '@Expansion/..'])(
    'ignores the stored folder name %j, which is not a plain @ folder',
    folderName => {
      writeAddon(install, 'plain');
      writeAddon(root, '@Outside');
      writeAddon(install, '.');

      expect(detect([mod(folderName)])).toEqual([]);
    },
  );

  it('detects nothing without an absolute install path', () => {
    // A relative path that does resolve to the files: it must sit on the drive of the cwd.
    const relative = mkdtempSync('aegis-detect-relative-');
    try {
      writeAddon(relative, '@Expansion');

      expect(detect([mod('@Expansion')], relative)).toEqual([]);
      expect(detect([mod('@Expansion')], '')).toEqual([]);
    } finally {
      rmSync(relative, { recursive: true, force: true });
    }
  });

  it.each(['missing', 'relative/dir', ''])(
    'always detects a module with no required addon, with install path %j',
    installPath => {
      const free: ModuleManifest = { ...AI, id: 'free', requires: { addons: [] } };
      const target = installPath === 'missing' ? path.join(root, 'missing') : installPath;

      expect([...detectModules(target, [], [free])]).toEqual(['free']);
      expect([...detectModules(target, [mod('@Expansion')], [free, AI])]).toEqual(['free']);
    },
  );

  it('requires every addon of a manifest, from any of the loaded mods', () => {
    const both: ModuleManifest = {
      ...AI,
      id: 'both',
      requires: { addons: ['a.pbo', 'B.pbo'] },
    };
    writeAddon(install, '@A', 'a.pbo');
    writeAddon(install, '@B', 'b.pbo');

    expect([...detectModules(install, [mod('@A')], [both])]).toEqual([]);
    expect([...detectModules(install, [mod('@A'), mod('@B')], [both])]).toEqual(['both']);
  });
});
