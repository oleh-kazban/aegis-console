import { describe, expect, it, vi } from 'vitest';

import { type SelectOption } from './Select.types';
import {
  findFirstEnabled,
  findLastEnabled,
  findNextEnabled,
  getNavigatedIndex,
  handleSelectKeyDown,
} from './select.utils';

const OPTIONS: SelectOption<string>[] = [
  { value: 'a', label: 'A', disabled: true },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C', disabled: true },
  { value: 'd', label: 'D' },
  { value: 'e', label: 'E', disabled: true },
];

describe('findFirstEnabled / findLastEnabled', () => {
  it('returns the first and last enabled indexes', () => {
    expect(findFirstEnabled(OPTIONS)).toBe(1);
    expect(findLastEnabled(OPTIONS)).toBe(3);
  });

  it('returns -1 for empty and all-disabled lists', () => {
    const disabled = OPTIONS.filter(o => o.disabled);
    expect(findFirstEnabled([])).toBe(-1);
    expect(findLastEnabled([])).toBe(-1);
    expect(findFirstEnabled(disabled)).toBe(-1);
    expect(findLastEnabled(disabled)).toBe(-1);
  });
});

describe('findNextEnabled', () => {
  it('skips disabled options in both directions', () => {
    expect(findNextEnabled(OPTIONS, 1, 1)).toBe(3);
    expect(findNextEnabled(OPTIONS, 3, -1)).toBe(1);
  });

  it('wraps around the ends', () => {
    expect(findNextEnabled(OPTIONS, 3, 1)).toBe(1);
    expect(findNextEnabled(OPTIONS, 1, -1)).toBe(3);
  });

  it('starts from the first enabled option when the index is -1', () => {
    expect(findNextEnabled(OPTIONS, -1, 1)).toBe(1);
  });

  it('returns -1 for empty and all-disabled lists', () => {
    expect(findNextEnabled([], 0, 1)).toBe(-1);
    expect(
      findNextEnabled(
        OPTIONS.filter(o => o.disabled),
        0,
        1,
      ),
    ).toBe(-1);
  });
});

describe('getNavigatedIndex', () => {
  it('maps navigation keys to enabled indexes', () => {
    expect(getNavigatedIndex('ArrowDown', OPTIONS, 1)).toBe(3);
    expect(getNavigatedIndex('ArrowUp', OPTIONS, 3)).toBe(1);
    expect(getNavigatedIndex('Home', OPTIONS, 3)).toBe(1);
    expect(getNavigatedIndex('End', OPTIONS, 1)).toBe(3);
  });

  it('returns null for non-navigation keys', () => {
    expect(getNavigatedIndex('a', OPTIONS, 1)).toBeNull();
    expect(getNavigatedIndex('Enter', OPTIONS, 1)).toBeNull();
  });
});

function setup(
  overrides: Partial<Parameters<typeof handleSelectKeyDown<string>>[0]> = {},
  key = 'x',
) {
  const event = { key, preventDefault: vi.fn() };
  const params = {
    event,
    disabled: false,
    isOpen: true,
    options: OPTIONS,
    highlightedIndex: 1,
    setHighlightedIndex: vi.fn(),
    selectOption: vi.fn(),
    open: vi.fn(),
    close: vi.fn(),
    focusButton: vi.fn(),
    ...overrides,
  };
  // The helper only reads key and calls preventDefault on the event.
  handleSelectKeyDown<string>(
    params as unknown as Parameters<typeof handleSelectKeyDown<string>>[0],
  );
  return params;
}

describe('handleSelectKeyDown', () => {
  it('does nothing when disabled', () => {
    const p = setup({ disabled: true, isOpen: false }, 'Enter');
    expect(p.open).not.toHaveBeenCalled();
    expect(p.event.preventDefault).not.toHaveBeenCalled();
  });

  it.each(['ArrowDown', 'ArrowUp', 'Enter', ' '])('opens when closed on %j', key => {
    const p = setup({ isOpen: false }, key);
    expect(p.open).toHaveBeenCalledTimes(1);
    expect(p.event.preventDefault).toHaveBeenCalled();
  });

  it('ignores other keys when closed', () => {
    const p = setup({ isOpen: false }, 'Escape');
    expect(p.open).not.toHaveBeenCalled();
  });

  it('moves the highlight with navigation keys when open', () => {
    const p = setup({}, 'ArrowDown');
    expect(p.setHighlightedIndex).toHaveBeenCalledWith(3);
    expect(p.event.preventDefault).toHaveBeenCalled();
  });

  it.each(['Enter', ' '])('selects the highlighted enabled option on %j', key => {
    const p = setup({}, key);
    expect(p.selectOption).toHaveBeenCalledWith(OPTIONS[1]);
  });

  it('does not select a disabled or missing highlighted option', () => {
    expect(setup({ highlightedIndex: 0 }, 'Enter').selectOption).not.toHaveBeenCalled();
    expect(setup({ highlightedIndex: -1 }, 'Enter').selectOption).not.toHaveBeenCalled();
  });

  it('closes and refocuses the trigger on Escape', () => {
    const p = setup({}, 'Escape');
    expect(p.close).toHaveBeenCalledTimes(1);
    expect(p.focusButton).toHaveBeenCalledTimes(1);
  });

  it('closes without refocusing on Tab', () => {
    const p = setup({}, 'Tab');
    expect(p.close).toHaveBeenCalledTimes(1);
    expect(p.focusButton).not.toHaveBeenCalled();
    expect(p.event.preventDefault).not.toHaveBeenCalled();
  });
});
