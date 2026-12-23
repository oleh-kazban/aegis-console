import { describe, expect, it } from 'vitest';

import { enUSTranslations } from './locales/en-US';
import { ukUATranslations } from './locales/uk-UA';

const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).sort();

const en = enUSTranslations.mods;
const uk = ukUATranslations.mods;

describe('mods replace strings (en-US and uk-UA)', () => {
  it('has the same mods.replace keys in both locales with the same placeholders', () => {
    const enKeys = Object.keys(en.replace).sort();
    expect(enKeys).toEqual(expect.arrayContaining(['batchLimit', 'moreRemain']));
    expect(Object.keys(uk?.replace ?? {}).sort()).toEqual(enKeys);
    for (const key of enKeys) {
      const enText = en.replace[key as keyof typeof en.replace];
      const ukText = uk?.replace?.[key as keyof typeof en.replace];
      expect(ukText, key).toEqual(expect.any(String));
      expect(placeholders(ukText ?? ''), key).toEqual(placeholders(enText));
    }
  });

  it('translates the real folder banner with every Ukrainian plural form', () => {
    const enKeys = Object.keys(en.banners).filter(k => k.startsWith('realFolders'));
    expect(enKeys).toEqual(
      expect.arrayContaining(['realFoldersTitle', 'realFoldersLocked', 'realFoldersBusy']),
    );
    const ukBanners = uk?.banners as Record<string, string> | undefined;
    for (const key of enKeys) {
      if (key.startsWith('realFoldersBody_')) continue;
      expect(ukBanners?.[key], key).toEqual(expect.any(String));
    }
    for (const form of ['one', 'few', 'many', 'other']) {
      expect(ukBanners?.[`realFoldersBody_${form}`], form).toContain('{{count}}');
    }
  });

  it('translates the real_folder disk status and its hint', () => {
    expect(uk?.diskStatus?.real_folder).toEqual(expect.any(String));
    expect(uk?.diskStatus?.real_folder_hint).toEqual(expect.any(String));
    expect(uk?.diskStatus?.real_folder).not.toBe(en.diskStatus.real_folder);
  });
});
