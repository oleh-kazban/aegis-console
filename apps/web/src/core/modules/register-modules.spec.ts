import { describe, expect, it } from 'vitest';

import { i18n, resolveApiErrorMessage, resolveNotificationMessage } from '../i18n/i18n';

import { allFakeModules } from './__fixtures__/fake-modules';
import { defineMessages, type ModulePageDef } from './module-web';
import { registerWebModules } from './register-modules';

const manifest = (id: string) => ({
  id,
  name: { 'en-US': id, 'uk-UA': id },
  requires: { addons: [] },
  mapLayerIds: [],
});
const pages = (...ids: string[]) =>
  ids.map(id => ({ ...allFakeModules[0].part?.pages?.[0], id }) as ModulePageDef);
const entry = (text: string) => ({ title: text, description: text });
const dictionaries = (errors: string[], notifications: string[] = []) => {
  const side = (word: string) => ({
    errors: Object.fromEntries(errors.map(code => [code, entry(`${word} ${code}`)])),
    notifications: Object.fromEntries(notifications.map(code => [code, entry(`${word} ${code}`)])),
    shell: { own: `${word} own` },
  });
  return defineMessages(side('en'), side('uk'));
};
const withMessages = (id: string, errors: string[], notifications: string[] = []) => ({
  manifest: manifest(id),
  part: { messages: dictionaries(errors, notifications) },
});
const code = (errorCode: string) => resolveApiErrorMessage({ errorCode });

describe('page ids', () => {
  it.each([
    [['a', 'a'], 'a'],
    [['Upper'], 'Upper'],
    [['a/b'], 'a/b'],
    [[''], ''],
  ])('refuses %j and names the module', (ids, bad) => {
    expect(() =>
      registerWebModules([{ manifest: manifest('reg-pages'), part: { pages: pages(...ids) } }]),
    ).toThrow(`Module "reg-pages" has a bad or repeated page id "${bad}"`);
  });

  it('accepts the same page id in two modules and a module without a web part', () => {
    expect(() =>
      registerWebModules([
        { manifest: manifest('reg-one'), part: { pages: pages('main', 'page-2') } },
        { manifest: manifest('reg-two'), part: { pages: pages('main') } },
        { manifest: manifest('reg-three') },
      ]),
    ).not.toThrow();
  });

  it('refuses the module id of the core dictionary', () => {
    expect(() => registerWebModules([{ manifest: manifest('translation') }])).toThrow(
      'translation',
    );
  });
});

describe('module dictionaries', () => {
  it('serves module error and success texts in both languages', async () => {
    registerWebModules([withMessages('reg-texts', ['REG_FAILED'], ['REG_SAVED'])]);

    expect(code('REG_FAILED')).toEqual(entry('en REG_FAILED'));
    expect(resolveNotificationMessage('REG_SAVED' as never)).toEqual(entry('en REG_SAVED'));

    await i18n.changeLanguage('uk-UA');
    expect(code('REG_FAILED')).toEqual(entry('uk REG_FAILED'));
    await i18n.changeLanguage('en-US');
  });

  it('cannot replace a core text', () => {
    const before = i18n.t('shell.emptyServers.title');

    registerWebModules([withMessages('reg-own', [])]);

    expect(i18n.t('shell.emptyServers.title')).toBe(before);
    expect(i18n.getResource('en-US', 'reg-own', 'shell.own')).toBe('en own');
    expect(i18n.getResource('en-US', 'translation', 'shell.own')).toBeUndefined();
  });

  it('allows the same module to register again', () => {
    const again = withMessages('reg-again', ['REG_AGAIN']);
    registerWebModules([again]);

    expect(() => registerWebModules([again])).not.toThrow();
  });

  it.each([
    ['error', ['VALIDATION_FAILED'], []],
    ['notification', [], ['MODS_BATCH_ADDED']],
  ])('refuses a core %s code and adds nothing', (_kind, errors, notifications) => {
    expect(() =>
      registerWebModules([withMessages('reg-core', ['REG_PARTIAL', ...errors], notifications)]),
    ).toThrow('reg-core');
    expect(code('REG_PARTIAL').title).not.toBe('en REG_PARTIAL');
  });

  it.each([
    ['error', ['REG_TAKEN'], []],
    ['notification', [], ['REG_TAKEN_NOTE']],
  ])('refuses another module %s code', (kind, errors, notifications) => {
    registerWebModules([withMessages(`reg-first-${kind}`, errors, notifications)]);

    expect(() =>
      registerWebModules([withMessages(`reg-second-${kind}`, errors, notifications)]),
    ).toThrow(`reg-second-${kind}`);
  });

  it('falls back to the server message for an unknown code', () => {
    expect(
      resolveApiErrorMessage({
        errorCode: 'NOBODY_KNOWS',
        apiMessage: 'Server says no',
      }),
    ).toMatchObject({ description: 'Server says no' });
  });
});
