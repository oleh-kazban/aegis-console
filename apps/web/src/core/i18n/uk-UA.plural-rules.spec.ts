import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { restoreEnglish } from './__fixtures__/uk-test-bundle';
import { ukUATranslations } from './locales/uk-UA';
import { i18n } from './index';

// R-UK-1 (docs-internal/product/translations.md): the real uk-UA dictionary picks the Ukrainian plural
// form for a count. Expected texts come from the dictionary, so the test does not pin wording.

/** The uk-UA string at a dotted path, or undefined. The uk-UA type has no _few/_many keys. */
function ukText(path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (node, key) =>
        typeof node === 'object' && node !== null
          ? Object.entries(node).find(([name]) => name === key)?.[1]
          : undefined,
      ukUATranslations,
    );
}

/** The uk-UA form at `path` with its {{count}} filled in, as i18next renders a small count. */
function expectedText(path: string, count: number): string {
  const text = ukText(path);
  if (typeof text !== 'string') throw new Error(`uk-UA has no string at ${path}`);
  return text.replace(/\{\{\s*count[^}]*\}\}/g, String(count));
}

beforeEach(async () => {
  await i18n.changeLanguage('uk-UA');
});

afterEach(async () => {
  await restoreEnglish();
});

describe.each(['ui.table.columnsHidden', 'mods.addMod.search.addCount'])(
  'uk-UA plural forms of %s (R-UK-1)',
  key => {
    it('has a different text for the one, few and many forms', () => {
      const forms = [ukText(`${key}_one`), ukText(`${key}_few`), ukText(`${key}_many`)];

      expect(forms.every(form => typeof form === 'string')).toBe(true);
      expect(new Set(forms).size).toBe(3);
    });

    it.each([
      [1, 'one'],
      [3, 'few'],
      [5, 'many'],
      [11, 'many'],
      [21, 'one'],
      [22, 'few'],
      [25, 'many'],
    ])('uses the %s count with the %s form', (count, form) => {
      expect(i18n.t(key, { count })).toBe(expectedText(`${key}_${form}`, count));
    });
  },
);
