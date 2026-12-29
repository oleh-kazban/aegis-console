import { afterEach, describe, expect, it } from 'vitest';

import { restoreEnglish, switchToUkrainianTestBundle } from './__fixtures__/uk-test-bundle';
import { enUSTranslations, i18n } from './index';

// R-STR-2 (docs-internal/product/translations.md): counts use plural-aware keys.

afterEach(async () => {
  await restoreEnglish();
});

/** Every dotted key path of the catalogue whose value is a string. */
function stringKeys(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') return [prefix];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    stringKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('en-US plural keys (R-STR-2)', () => {
  it('gives every _one key a sibling _other key', () => {
    const keys = new Set(stringKeys(enUSTranslations));
    const missingOther = [...keys]
      .filter(key => key.endsWith('_one'))
      .filter(key => !keys.has(`${key.slice(0, -'_one'.length)}_other`));

    expect(missingOther).toEqual([]);
  });

  it('says "1 column hidden" for one hidden column', () => {
    expect(i18n.t('ui.table.columnsHidden', { count: 1 })).toBe('1 column hidden');
  });

  it('says "3 columns hidden" for three hidden columns', () => {
    expect(i18n.t('ui.table.columnsHidden', { count: 3 })).toBe('3 columns hidden');
  });
});

describe('uk-UA plural forms (R-STR-2)', () => {
  const UK_PLURALS = {
    ui: {
      table: {
        columnsHidden_one: 'one:{{count}}',
        columnsHidden_few: 'few:{{count}}',
        columnsHidden_many: 'many:{{count}}',
        columnsHidden_other: 'other:{{count}}',
      },
    },
  };

  it.each([
    [1, 'one:1'],
    [3, 'few:3'],
    [5, 'many:5'],
    [21, 'one:21'],
  ])('picks the Ukrainian form for count %i', async (count, expected) => {
    await switchToUkrainianTestBundle(UK_PLURALS);

    expect(i18n.t('ui.table.columnsHidden', { count })).toBe(expected);
  });
});
