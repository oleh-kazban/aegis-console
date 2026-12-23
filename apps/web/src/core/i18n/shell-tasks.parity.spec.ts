import { describe, expect, it } from 'vitest';

import { MOD_TASK_STAGES } from '@aegis/api-contracts';

import { shellEnUS } from './locales/en-US/shell';
import { shellUkUA } from './locales/uk-UA/shell';

const SLICE_B_KEYS = [
  'downloadingProgress',
  'pillCompact',
  'currentMod',
  'stageWithTime',
  'progressActive',
  'modsInstalled',
  'showMods',
  'hideMods',
  'showFinished',
  'andMore',
  'elapsed.seconds',
  'elapsed.minutes',
  'elapsed.hours',
  ...MOD_TASK_STAGES.map(stage => `stage.${stage}`),
];

function lookup(tree: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (node, key) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined,
      tree,
    );
}

const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).sort();

describe('shell.tasks keys of the progress and stages slice (UX-21)', () => {
  it.each(SLICE_B_KEYS)('%s exists in en-US and uk-UA with the same placeholders', key => {
    const en = lookup(shellEnUS.tasks, key);
    const uk = lookup(shellUkUA.tasks, key);

    expect(typeof en).toBe('string');
    expect(typeof uk).toBe('string');
    expect(placeholders(uk as string)).toEqual(placeholders(en as string));
  });
});
