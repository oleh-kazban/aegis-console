import { describe, expect, it } from 'vitest';

import type { TableColumnItem } from '@aegis/ui';

import { reconcileColumns } from './reconcile-columns';

let language = 'en';
const column = (id: string, isVisible = true, canHide = true): TableColumnItem => ({
  id,
  get label() {
    return `${language}:${id}`;
  },
  isVisible,
  canHide,
});

const DEFAULTS = [
  column('name', true, false),
  column('a'),
  column('b', false),
  column('toggle'),
  column('actions', true, false),
];
const TRAILING = ['toggle', 'actions'];

const shape = (stored: unknown) =>
  reconcileColumns(stored, DEFAULTS, TRAILING).map(c => `${c.id}${c.isVisible ? '+' : '-'}`);

describe('reconcileColumns (AC-6)', () => {
  const defaults = ['name+', 'a+', 'b-', 'toggle+', 'actions+'];

  it.each([null, undefined, 'x', {}, [], [null, 7, { id: 3 }]])(
    'gives the defaults for %j',
    stored => {
      expect(shape(stored)).toEqual(defaults);
    },
  );

  it('keeps the saved order and visibility', () => {
    const stored = [
      { id: 'b', isVisible: true },
      { id: 'name' },
      { id: 'a', isVisible: false },
      { id: 'toggle' },
      { id: 'actions' },
    ];

    expect(shape(stored)).toEqual(['b+', 'name+', 'a-', 'toggle+', 'actions+']);
  });

  it('drops unknown and duplicate ids and keeps locked columns visible', () => {
    const stored = [
      { id: 'gone' },
      { id: 'name', isVisible: false },
      { id: 'a', isVisible: false },
      { id: 'a', isVisible: true },
      { id: 'actions', isVisible: false },
    ];

    expect(shape(stored)).toEqual(['name+', 'a-', 'b-', 'toggle+', 'actions+']);
  });

  it('adds a missing trailing column after the body columns, in trailing order', () => {
    expect(shape([{ id: 'toggle' }])).toEqual(['name+', 'a+', 'b-', 'toggle+', 'actions+']);
    expect(shape([{ id: 'name' }, { id: 'a' }, { id: 'b' }])).toEqual(defaults);
  });

  it('keeps labels live when the language changes', () => {
    const [first] = reconcileColumns([{ id: 'a', isVisible: false }], DEFAULTS, TRAILING);
    language = 'uk';

    expect(first?.label).toBe('uk:a');
    language = 'en';
  });
});
