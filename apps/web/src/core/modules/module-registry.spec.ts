import { Blocks } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LocalizedText } from '@aegis/module-api';

import { allFakeModules, fakeModules, modulesResponse } from './__fixtures__/fake-modules';
import {
  expansionItems,
  findModule,
  hasModules,
  localized,
  modulePageName,
} from './module-registry';

vi.mock('../../modules.generated', async () => ({
  modules: (await import('./__fixtures__/fake-modules')).fakeModules,
}));

afterEach(() => {
  fakeModules.splice(0, fakeModules.length, ...allFakeModules);
});

describe('localized', () => {
  const text = { 'en-US': 'Loot', 'uk-UA': 'Здобич' };

  it.each([
    ['uk-UA', 'Здобич'],
    ['en-US', 'Loot'],
    ['de-DE', 'Loot'],
  ])('reads %s as %s', (language, expected) => {
    expect(localized(text, language)).toBe(expected);
  });

  it('requires a module name in both languages (checked by the type check)', () => {
    // @ts-expect-error uk-UA is missing
    const incomplete: LocalizedText = { 'en-US': 'Loot' };

    expect(incomplete).toBeDefined();
  });
});

describe('the build list', () => {
  it('reports whether the build has modules', () => {
    expect(hasModules()).toBe(true);

    fakeModules.splice(0);

    expect(hasModules()).toBe(false);
  });

  it('finds a module by id only', () => {
    expect(findModule('fake-loot')?.manifest.id).toBe('fake-loot');
    expect(findModule('nope')).toBeUndefined();
  });
});

describe('modulePageName', () => {
  it.each([
    ['/modules/fake-patrol', 'en-US', 'Patrols'],
    ['/modules/fake-patrol/', 'en-US', 'Patrols'],
    ['/modules/fake-loot', 'uk-UA', 'Здобич'],
  ])('names %s in %s', (pathname, language, expected) => {
    expect(modulePageName(pathname, language)).toBe(expected);
  });

  it.each([
    '/modules/fake-layers',
    '/modules/unknown',
    '/modules',
    '/modules/fake-patrol/extra',
    '/settings/modules',
    '/x/modules/fake-patrol',
  ])('has no name for %s', pathname => {
    expect(modulePageName(pathname, 'en-US')).toBeUndefined();
  });
});

describe('expansionItems', () => {
  it('lists active modules with a menu item in build order', () => {
    const data = modulesResponse('fake-trader', 'fake-loot', 'fake-layers', 'fake-patrol');

    expect(expansionItems({ modules: [...data.modules].reverse() }, 'en-US')).toEqual([
      { to: '/modules/fake-patrol', label: 'Patrol menu', icon: Blocks, requiresServer: true },
      { to: '/modules/fake-trader', label: 'Trader menu', icon: Blocks, requiresServer: true },
    ]);
  });

  it('uses the menu name of the current language', () => {
    const [item] = expansionItems(modulesResponse('fake-trader'), 'uk-UA');

    expect(item.label).toBe('Меню торговців');
  });

  it('is empty without data or without an active module with a menu item', () => {
    expect(expansionItems(undefined, 'en-US')).toEqual([]);
    expect(expansionItems(modulesResponse(), 'en-US')).toEqual([]);
    expect(expansionItems(modulesResponse('fake-loot', 'fake-layers'), 'en-US')).toEqual([]);
  });
});
