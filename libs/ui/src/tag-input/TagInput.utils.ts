import type { TagOption } from './TagInput.types';

export function defaultTransformTag(tag: string): string {
  return tag.trim();
}

export function normalizeSuggestions(suggestions?: (string | TagOption)[]): TagOption[] {
  if (!suggestions) return [];
  return suggestions.map(s => (typeof s === 'string' ? { value: s, label: s } : s));
}

export function checkDelimiterMatch(key: string, delimiters: string[]): boolean {
  return delimiters.includes(key);
}

export function getNextSuggestionIndex(
  key: string,
  currentIndex: number,
  options: TagOption[],
): number {
  const total = options.length;
  if (total === 0) return -1;
  let step = 0;
  if (key === 'ArrowDown') {
    step = 1;
  } else if (key === 'ArrowUp') {
    step = -1;
  }
  if (step === 0) return -1;

  let next = currentIndex;
  for (let i = 0; i < total; i++) {
    next = (next + step + total) % total;
    if (!options[next].disabled) {
      return next;
    }
  }
  return -1;
}
