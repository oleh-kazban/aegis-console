import { describe, expect, it } from 'vitest';

import { worldEnUS } from '@aegis/web/core/i18n/locales/en-US/world';
import { worldUkUA } from '@aegis/web/core/i18n/locales/uk-UA/world';

function flatten(node: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof node === 'string') {
    out.set(prefix, node);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      for (const [path, value] of flatten(v, prefix ? `${prefix}.${k}` : k)) out.set(path, value);
    }
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map(m => m[1]).sort();
const en = flatten(worldEnUS);
const uk = flatten(worldUkUA);

describe('world i18n namespace parity', () => {
  it('has every en-US key in uk-UA', () => {
    expect([...en.keys()].filter(k => !uk.has(k))).toEqual([]);
  });

  it('has no uk-UA key missing from en-US', () => {
    expect([...uk.keys()].filter(k => !en.has(k))).toEqual([]);
  });

  it('keeps the same interpolation placeholders per key', () => {
    const drift = [...en].filter(
      ([k, v]) => uk.has(k) && placeholders(v).join() !== placeholders(uk.get(k) ?? '').join(),
    );
    expect(drift.map(([k]) => k)).toEqual([]);
  });

  it('names the server world in the shown-pack mismatch notice in both locales', () => {
    expect(placeholders(en.get('loot.shownPackMismatch') ?? '')).toEqual(['world']);
    expect(placeholders(uk.get('loot.shownPackMismatch') ?? '')).toEqual(['world']);
  });

  it('has no empty translation', () => {
    expect([...uk].filter(([, v]) => v.trim() === '').map(([k]) => k)).toEqual([]);
  });
});
