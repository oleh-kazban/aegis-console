import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// R-UK-1 (docs-internal/product/translations.md): the FAQ has a Ukrainian copy, faq.uk-UA.md at the
// repository root, with the same sections as the English one. `pnpm docs:sync` copies it to
// /assets/content/uk-UA/faq.md, where useStaticDoc reads it.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const enFaqPath = path.join(repoRoot, 'faq.md');
const ukFaqPath = path.join(repoRoot, 'faq.uk-UA.md');

/** The level (1 to 6) of each Markdown heading in order, outside fenced code blocks. */
function headingLevels(markdown: string): number[] {
  const withoutCode = markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
  return withoutCode
    .split(/\r?\n/)
    .map(line => /^(#{1,6})\s/.exec(line)?.[1]?.length)
    .filter((level): level is number => level !== undefined);
}

describe('Ukrainian FAQ (R-UK-1)', () => {
  it('exists next to the English FAQ', () => {
    expect(existsSync(ukFaqPath)).toBe(true);
  });

  it('is not empty', () => {
    expect(readFileSync(ukFaqPath, 'utf8').trim()).not.toBe('');
  });

  // CR-5: the same outline, not just the same number of headings.
  it('has the same sequence of heading levels as the English FAQ', () => {
    const enLevels = headingLevels(readFileSync(enFaqPath, 'utf8'));

    expect(enLevels.length).toBeGreaterThan(0);
    expect(headingLevels(readFileSync(ukFaqPath, 'utf8'))).toEqual(enLevels);
  });

  it('reads heading levels in order and skips headings inside code fences', () => {
    const markdown = ['# A', '## B', '```', '# not a heading', '```', '### C', '## D'].join('\n');

    expect(headingLevels(markdown)).toEqual([1, 2, 3, 2]);
  });
});
