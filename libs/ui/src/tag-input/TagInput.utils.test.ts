import { describe, expect, it } from 'vitest';

import { getNextSuggestionIndex } from './TagInput.utils';

const opt = (value: string, disabled = false) => ({ value, label: value, disabled });

describe('getNextSuggestionIndex', () => {
  it('returns -1 for an empty list', () => {
    expect(getNextSuggestionIndex('ArrowDown', -1, [])).toBe(-1);
  });

  it('skips disabled options and wraps around', () => {
    const options = [opt('a'), opt('b', true), opt('c')];
    expect(getNextSuggestionIndex('ArrowDown', 0, options)).toBe(2);
    expect(getNextSuggestionIndex('ArrowDown', 2, options)).toBe(0);
    expect(getNextSuggestionIndex('ArrowUp', 0, options)).toBe(2);
  });

  it('returns -1 when every option is disabled', () => {
    expect(getNextSuggestionIndex('ArrowDown', 0, [opt('a', true), opt('b', true)])).toBe(-1);
  });
});
