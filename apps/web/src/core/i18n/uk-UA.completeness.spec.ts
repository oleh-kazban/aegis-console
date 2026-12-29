import { describe, expect, it } from 'vitest';

import { enUSTranslations } from './locales/en-US';
import { ukUATranslations } from './locales/uk-UA';

// R-UK-1 (docs-internal/product/translations.md): the uk-UA dictionary covers every en-US key, app and
// kit, with every plural form Ukrainian needs. Runtime-only: the uk-UA type is a deep partial.

/** CodeMirror phrase overrides: English keeps the built-in text (`{}`), uk-UA may add any key. */
const PHRASES_PATH = 'ui.codeEditor.phrases';

/** The plural forms Ukrainian uses (CLDR: one, few, many, other); `zero` only where en-US has it. */
const UK_PLURAL_FORMS = ['one', 'few', 'many', 'other'] as const;
const PLURAL_SUFFIX = /^(.*)_(zero|one|two|few|many|other)$/;

/**
 * en-US values that stay the same in Ukrainian. Exact strings only, each with its reason.
 * A value whose text has no Latin letters once placeholders, tags and `$t(...)` are removed
 * (for example `{{reason}}` alone) may also stay the same; see `hasNoTranslatableText`.
 */
const SAME_IN_UKRAINIAN: ReadonlyMap<string, string> = new Map([
  ['Aegis', 'product name'],
  ['AEGIS', 'product name, upper case'],
  ['DayZ', 'game name'],
  ['Steam', 'brand name'],
  ['SteamCMD', 'tool name'],
  ['RCON', 'protocol name'],
  ['RPT', 'DayZ engine log file extension, used as is in Ukrainian UIs'],
  ['ADM', 'DayZ admin log file extension, used as is in Ukrainian UIs'],
  ['GUID', 'BattlEye identifier abbreviation, used as is in Ukrainian UIs'],
  ['BattlEye', 'brand name'],
  ['BattlEye GUID', 'brand name and identifier abbreviation (players table column)'],
  ['RCON ID', 'protocol name and ID (players table column)'],
  ['GUID {{id}}', 'GUID is used as is in Ukrainian UIs; id is a value'],
  ['UID {{id}}', 'UID is used as is in Ukrainian UIs; id is a value'],
  ['IP {{address}}', 'IP is used as is in Ukrainian UIs; address is a value'],
  ['PID', 'process id abbreviation, used as is in Ukrainian UIs'],
  ['OK', 'health status, used as is in Ukrainian UIs'],
  ['ID: {{id}}', 'ID is used as is in Ukrainian UIs'],
  ['ID: {{id}} • {{target}}', 'ID is used as is in Ukrainian UIs; target is a value'],
]);

/** Dotted path of every leaf; arrays by index. Skips the phrase overrides, checked on their own. */
function flatten(value: unknown, prefix = ''): Map<string, unknown> {
  const leaves = new Map<string, unknown>();
  if (prefix === PHRASES_PATH) return leaves;
  if (typeof value !== 'object' || value === null) {
    leaves.set(prefix, value);
    return leaves;
  }
  for (const [key, child] of Object.entries(value)) {
    for (const [path, leaf] of flatten(child, prefix ? `${prefix}.${key}` : key)) {
      leaves.set(path, leaf);
    }
  }
  return leaves;
}

const en = flatten(enUSTranslations);
const uk = flatten(ukUATranslations);

/** Plural bases of en-US: `x` where `x_other` exists. */
const pluralBases = new Set(
  [...en.keys()]
    .map(path => PLURAL_SUFFIX.exec(path))
    .filter(match => match !== null && en.has(`${match[1]}_other`))
    .map(match => match?.[1] ?? ''),
);

function isPluralForm(path: string): boolean {
  const match = PLURAL_SUFFIX.exec(path);
  return match !== null && pluralBases.has(match[1] ?? '');
}

const plainKeys = [...en.keys()].filter(path => !isPluralForm(path));

/** Every uk-UA plural path with the en-US form it is compared with. */
const ukPluralForms: { path: string; form: string; reference: string }[] = [...pluralBases].flatMap(
  base => {
    const forms: string[] = [...UK_PLURAL_FORMS];
    if (en.has(`${base}_zero`)) forms.push('zero');
    return forms.map(form => ({
      path: `${base}_${form}`,
      form,
      reference: form === 'zero' ? `${base}_zero` : `${base}_other`,
    }));
  },
);

/** Every expected uk-UA path, paired with the en-US path its text is compared with. */
const expectedPairs: { path: string; reference: string }[] = [
  ...plainKeys.map(path => ({ path, reference: path })),
  ...ukPluralForms.map(({ path, reference }) => ({ path, reference })),
];
const expectedPaths = new Set(expectedPairs.map(({ path }) => path));

/** The text inside each `{{…}}`, and the text with every `{{…}}` removed. Split, not regex, to stay linear. */
function splitPlaceholders(text: string): { inner: string[]; outer: string } {
  const [first = '', ...rest] = text.split('{{');
  const inner: string[] = [];
  let outer = first;
  for (const part of rest) {
    const end = part.indexOf('}}');
    inner.push(end < 0 ? part : part.slice(0, end));
    outer += end < 0 ? '' : part.slice(end + 2);
  }
  return { inner, outer };
}

/** Interpolation names: `{{count}}`, `{{ value, number }}` → count, value. */
function interpolations(text: string): string[] {
  return splitPlaceholders(text).inner.map(inner => inner.trim().split(/[\s,]/)[0] ?? '');
}

/** Full <Trans> tag tokens (`<code>`, `</code>`, `<icon/>`), whitespace removed, so a dropped closing tag counts. */
function transTags(text: string): string[] {
  return [...text.matchAll(/<\/?[A-Za-z][\w-]*\s*\/?>/g)].map(match => match[0].replace(/\s/g, ''));
}

function nestedKeys(text: string): string[] {
  return [...text.matchAll(/\$t\(\s*([^,)\s]+)/g)].map(match => match[1] ?? '');
}

function sortedSet(names: string[]): string[] {
  return [...new Set(names)].sort();
}

function hasNoTranslatableText(text: string): boolean {
  const stripped = splitPlaceholders(text.replace(/\$t\([^)]*\)/g, '')).outer.replace(
    /<\/?[A-Za-z][\w-]*\s*\/?>/g,
    '',
  );
  return !/[A-Za-z]/.test(stripped);
}

/**
 * Paths whose uk-UA and en-US texts use different names; `count` handled by its own test.
 * `unique` compares de-duplicated names; without it every occurrence must match (tag tokens).
 */
function placeholderMismatches(extract: (text: string) => string[], unique = true): string[] {
  const normalize = (names: string[]) => (unique ? sortedSet(names) : [...names].sort());
  return expectedPairs.flatMap(({ path, reference }) => {
    const ukText = uk.get(path);
    const enText = en.get(reference);
    if (typeof ukText !== 'string' || typeof enText !== 'string') return [];
    const ukNames = normalize(
      extract(ukText).filter(name => name !== 'count' || !isPluralForm(path)),
    );
    const enNames = normalize(
      extract(enText).filter(name => name !== 'count' || !isPluralForm(path)),
    );
    return ukNames.join() === enNames.join()
      ? []
      : [`${path}: en-US [${enNames.join(', ')}], uk-UA [${ukNames.join(', ')}]`];
  });
}

describe('uk-UA dictionary completeness (R-UK-1)', () => {
  it('finds the en-US plural keys it checks', () => {
    expect(pluralBases).toContain('ui.table.columnsHidden');
    expect(pluralBases).toContain('mods.addMod.search.addCount');
  });

  it('has every non-plural en-US key', () => {
    expect(plainKeys.filter(path => !uk.has(path))).toEqual([]);
  });

  it('has the one, few, many and other forms (and zero where en-US has it) for every plural key', () => {
    expect(ukPluralForms.filter(({ path }) => !uk.has(path)).map(({ path }) => path)).toEqual([]);
  });

  it('has no keys that en-US lacks', () => {
    expect([...uk.keys()].filter(path => !expectedPaths.has(path))).toEqual([]);
  });

  it('uses a non-empty string for every value', () => {
    const offenders = [...uk.entries()]
      .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
      .map(([path]) => path);

    expect(offenders).toEqual([]);
  });

  it('translates every value unless the en-US text stays the same in Ukrainian', () => {
    const offenders = expectedPairs
      .filter(({ path, reference }) => {
        const enText = en.get(reference);
        return (
          typeof enText === 'string' &&
          uk.get(path) === enText &&
          !SAME_IN_UKRAINIAN.has(enText) &&
          !hasNoTranslatableText(enText)
        );
      })
      .map(({ path }) => path);

    expect(offenders).toEqual([]);
  });

  it('keeps the {{interpolation}} names of en-US', () => {
    expect(placeholderMismatches(interpolations)).toEqual([]);
  });

  // CR-4: every opening, closing and self-closing tag, so a dropped `</code>` fails.
  it('keeps every <Trans> tag token of en-US', () => {
    expect(placeholderMismatches(transTags, false)).toEqual([]);
  });

  it('reads full <Trans> tag tokens, closing and self-closing ones included', () => {
    expect(transTags('Run <code>x</code> then <icon/> and <b >y</b >')).toEqual([
      '<code>',
      '</code>',
      '<icon/>',
      '<b>',
      '</b>',
    ]);
  });

  it('keeps the $t(...) references of en-US', () => {
    expect(placeholderMismatches(nestedKeys)).toEqual([]);
  });

  // CR-3: Ukrainian `_one` also covers 21, 31…, so it needs {{count}} whenever en `_other` has it.
  it('keeps {{count}} in every plural form, `_one` included, when the en-US `_other` has it', () => {
    const offenders = ukPluralForms
      .filter(({ path, reference }) => {
        const enText = en.get(reference);
        const ukText = uk.get(path);
        return (
          typeof enText === 'string' &&
          typeof ukText === 'string' &&
          interpolations(enText).includes('count') &&
          !interpolations(ukText).includes('count')
        );
      })
      .map(({ path }) => path);

    expect(offenders).toEqual([]);
  });

  it('gives the CodeMirror phrase overrides non-empty string values', () => {
    const phrases: unknown = ukUATranslations.ui?.codeEditor?.phrases ?? {};
    const offenders = Object.entries(typeof phrases === 'object' && phrases !== null ? phrases : {})
      .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
      .map(([key]) => key);

    expect(typeof phrases).toBe('object');
    expect(offenders).toEqual([]);
  });
});
