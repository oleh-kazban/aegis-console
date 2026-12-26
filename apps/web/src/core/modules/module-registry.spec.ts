import { Route, Shield, Store, Wrench } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LocalizedText } from '@aegis/module-api';

import { allFakeModules, fakeModules, modulesResponse } from './__fixtures__/fake-modules';
import {
  findModule,
  findPage,
  hasModules,
  localized,
  moduleMenuItems,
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

describe('findPage', () => {
  it('finds a page of its module only', () => {
    expect(findPage('fake-patrol', 'log')?.id).toBe('log');
    expect(findPage('fake-loot', 'log')).toBeUndefined();
    expect(findPage('fake-layers', 'main')).toBeUndefined();
    expect(findPage('nope', 'main')).toBeUndefined();
  });
});

describe('modulePageName', () => {
  it.each([
    ['/modules/fake-patrol/routes', 'en-US', 'Patrol routes'],
    ['/modules/fake-patrol/routes/', 'en-US', 'Patrol routes'],
    ['/modules/fake-patrol/log', 'uk-UA', 'Журнал патрулів'],
  ])('names %s in %s by the page title', (pathname, language, expected) => {
    expect(modulePageName(pathname, language)).toBe(expected);
  });

  it.each([
    '/modules/fake-patrol',
    '/modules/fake-patrol/nope',
    '/modules/fake-layers/main',
    '/modules/unknown/main',
    '/modules',
    '/modules/fake-patrol/routes/deeper',
    '/settings/modules',
    '/x/modules/fake-patrol/routes',
  ])('has no name for %s', pathname => {
    expect(modulePageName(pathname, 'en-US')).toBeUndefined();
  });
});

describe('moduleMenuItems', () => {
  const item = (section: string, to: string, label: string, icon: unknown) => ({
    section,
    to,
    label,
    icon,
    requiresServer: true,
  });

  it('lists the menu pages of active modules in build then page order', () => {
    const data = modulesResponse('fake-trader', 'fake-loot', 'fake-layers', 'fake-patrol');

    expect(moduleMenuItems({ modules: [...data.modules].reverse() }, 'en-US')).toEqual([
      item('world', '/modules/fake-patrol/routes', 'Patrol menu', Shield),
      item('configuration', '/modules/fake-patrol/setup', 'Patrol settings', Wrench),
      item('world', '/modules/fake-trader/market', 'Trader menu', Store),
      item('expansion', '/modules/fake-trader/extra', 'Trader bonus', Route),
    ]);
  });

  it('uses the menu label of the current language', () => {
    const [first] = moduleMenuItems(modulesResponse('fake-trader'), 'uk-UA');

    expect(first.label).toBe('Меню торговців');
  });

  it('is empty without data or without an active module with a menu item', () => {
    expect(moduleMenuItems(undefined, 'en-US')).toEqual([]);
    expect(moduleMenuItems(modulesResponse(), 'en-US')).toEqual([]);
    expect(moduleMenuItems(modulesResponse('fake-loot', 'fake-layers'), 'en-US')).toEqual([]);
  });
});
