/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import fontsCss from './fonts.css?raw';
import keyframesCss from './keyframes.css?raw';
import themeCss from './theme.css?raw';
import themesCss from './themes.css?raw';

// Source-text checks for R-TOK-1..7 (docs/product/ui-foundations.md, part A).
// Sources are read with import.meta.glob (libs/ui must not import node:fs).
// Token names below are the contract the implementation must use.

const kitGlob = import.meta.glob('../**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const sidebarGlob = import.meta.glob('../../../../apps/web/src/components/layout/Sidebar.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

// aegis-theme.ts is the code editor theme: its colors are covered by R12, not part A.
const R12_EXCLUDED = ['/code-editor/aegis-theme.ts'];

const stripComments = (s: string): string =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('//'))
    .join('\n');

const isKitSource = (p: string): boolean =>
  !/\.(test|spec|stories)\.tsx?$/.test(p) && !p.endsWith('.d.ts') && !p.includes('/vitest-env');

const kitSources = Object.entries(kitGlob)
  .filter(([p]) => isKitSource(p))
  .map(([p, c]) => [p.replace(/^\.\.\//, '/'), stripComments(c)] as const);

// Kit sources outside the styles folder and the R12 exclusions.
const scanned = [
  ...kitSources.filter(
    ([p]) => !p.startsWith('/styles/') && !R12_EXCLUDED.some(e => p.endsWith(e)),
  ),
  ...Object.entries(sidebarGlob).map(([p, c]) => [p, stripComments(c)] as const),
];

const stripCssComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');

const themes = stripCssComments(themesCss);
const css = stripCssComments([themesCss, themeCss].join('\n'));
// The :root block of themes.css holds the real values; theme.css only maps names (--x: var(--x)).
const rootBlock = themes.slice(0, themes.indexOf('\n}'));
const allCss = [fontsCss, themesCss, themeCss, keyframesCss].join('\n');

const offenders = (re: RegExp): string[] => scanned.filter(([, c]) => re.test(c)).map(([p]) => p);

describe('design tokens are defined (R-TOK-1, R-TOK-2, R-TOK-4)', () => {
  it('sanity: the scan sees kit sources and the sidebar', () => {
    expect(scanned.length).toBeGreaterThan(50);
    expect(scanned.some(([p]) => p.endsWith('Sidebar.tsx'))).toBe(true);
  });

  it.each([
    ['--text-caption', /--text-caption\s*:\s*11px/],
    ['--text-caption line height', /--text-caption--line-height\s*:/],
    ['--text-micro', /--text-micro\s*:\s*10px/],
    ['--text-micro line height', /--text-micro--line-height\s*:/],
    ['form label style', /--text-form-label\s*:\s*12px/],
    ['form hint style', /--text-form-hint\s*:/],
    ['popup z-index', /--z-popup\s*:/],
    ['toast z-index', /--z-toast\s*:/],
    ['modal z-index', /--z-modal\s*:/],
  ])('defines %s', (_name, re) => {
    expect(css).toMatch(re);
  });

  it('orders the z-index scale popup < toast < modal', () => {
    const z = (n: string): number => Number(new RegExp(`--z-${n}\\s*:\\s*(\\d+)`).exec(css)?.[1]);
    expect(z('popup')).toBeLessThan(z('toast'));
    expect(z('toast')).toBeLessThan(z('modal'));
  });

  // Real values live in the :root block of themes.css (one value for every theme).
  it.each(['scrim', 'toggle-knob', 'on-image', 'on-image-surface'])(
    'defines --color-%s with a color value in :root of themes.css',
    name => {
      expect(rootBlock).toMatch(new RegExp(`--color-${name}:\\s*(#|rgba?\\()`));
    },
  );

  it('defines the HeroBanner gradient colors as tokens in :root', () => {
    expect(rootBlock).toMatch(/--color-hero-[\w-]+:\s*(#|rgba?\()/);
  });
});

describe('one focus ring (R-TOK-3)', () => {
  it('defines a single shared focus-ring utility: 2px ring, 2px offset, brand color', () => {
    const defs = css.match(/@utility\s+focus-ring\b/g) ?? [];
    expect(defs).toHaveLength(1);
    const body = /@utility\s+focus-ring\b\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(body).toMatch(/2px/);
    expect(body).toMatch(/--color-primary/);
    expect(body.match(/2px/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('defines the inset ring for clipped containers next to the shared ring', () => {
    expect(css).toMatch(/@utility\s+focus-inset-ring\b/);
  });

  it('leaves no ring or ring-offset focus style in kit sources or the sidebar', () => {
    // `focus:ring-0` only resets the browser ring and is fine. A plain `ring-2` (the FileUploader
    // drag-over highlight, the notification badge) is not a focus style, so it is not matched.
    expect(offenders(/\b(?:peer-)?(?:focus|focus-visible|focus-within):ring(?!-0\b)/)).toEqual([]);
    expect(offenders(/\bring-offset-/)).toEqual([]);
  });

  it('never removes the focus outline without a replacement on the same element', () => {
    const bad: string[] = [];
    for (const [p, c] of scanned) {
      for (const m of c.matchAll(/className=\{?[`"]/g)) {
        const quote = m[0].at(-1) ?? '';
        // Inner <input>/<textarea> elements rely on the wrapper's focus-within ring.
        const tag = c.slice(c.lastIndexOf('<', m.index) + 1, m.index).trimStart();
        if (tag.startsWith('input') || tag.startsWith('textarea')) continue;
        const start = m.index + m[0].length;
        const value = c.slice(start, c.indexOf(quote, start));
        const removes =
          value.includes('focus:outline-none') || value.includes('focus-visible:outline-none');
        if (removes && !value.includes('focus-ring') && !value.includes('focus-inset-ring')) {
          bad.push(p);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('keeps popup surfaces on tokens: no z-50, shadow-lg or shadow-md in kit sources', () => {
    const kit = kitSources.filter(([p]) => !p.startsWith('/styles/'));
    const bad = kit.filter(([, c]) => /\bz-50\b|zIndex:\s*50\b|\bshadow-(lg|md)\b/.test(c));
    expect(bad.map(([p]) => p)).toEqual([]);
  });

  it.each([
    '/autosuggest/Autosuggest.tsx',
    '/breadcrumbs/Breadcrumbs.tsx',
    '/button/Button.tsx',
    '/checkbox/Checkbox.tsx',
    '/date-picker/DatePicker.tsx',
    '/file-uploader/FileUploader.utils.ts',
    '/input/Input.tsx',
    '/input/PasswordInput.tsx',
    '/menu/FloatingMenu.tsx',
    '/pagination/Pagination.tsx',
    '/select/Select.tsx',
    '/tabs/Tabs.tsx',
    '/tag-input/TagInput.tsx',
    '/toggle/Toggle.tsx',
    '/table/Table.tsx',
    '/log-viewer/LogViewer.tsx',
    '/tag/Tag.tsx',
    '/notice/Notice.tsx',
    '/notification-menu/NotificationMenu.tsx',
    '/table/TableBulkActions.tsx',
    '/table/TableColumnVisibility.tsx',
    '/toast/CustomToast.tsx',
    '/layout/Sidebar.tsx',
  ])('%s uses the shared focus-ring or focus-inset-ring', file => {
    const source = scanned.find(([p]) => p.endsWith(file))?.[1];
    expect(source).toBeDefined();
    expect(source).toMatch(/\bfocus-(inset-)?ring\b/);
  });
});

describe('no arbitrary font sizes (R-TOK-1)', () => {
  it('has no text-[Npx] literal in kit sources', () => {
    expect(offenders(/\btext-\[\d+(\.\d+)?px\]/)).toEqual([]);
  });
});

describe('no raw colors outside the styles folder (R-TOK-5)', () => {
  it('has no bg-black, bg-white, text-white, border-white or their opacity forms', () => {
    expect(offenders(/\b(bg|text|border)-(white|black)\b/)).toEqual([]);
  });

  it('has no rgba( literal', () => {
    expect(offenders(/rgba\(/)).toEqual([]);
  });
});

describe('every referenced token is defined (R-TOK-4, R-TOK-6)', () => {
  const defined = new Set<string>();
  // A name followed by ':' (optionally quoted) is a definition. Custom properties a component
  // sets itself (inline style or arbitrary property) count too.
  for (const text of [allCss, ...kitSources.map(([, c]) => c)]) {
    for (const m of text.matchAll(/--[\w-]+/g)) {
      const end = m.index + m[0].length;
      const after = text.slice(end, end + 4).replace(/^['"]/, '');
      if (after.trimStart().startsWith(':')) defined.add(m[0]);
    }
  }

  it('resolves every var(--token) used by kit sources and css', () => {
    const used = new Map<string, string>();
    for (const [p, c] of [...kitSources, ['css', allCss] as const]) {
      for (const m of c.matchAll(/var\(\s*(--[\w-]+)/g)) {
        if (!m[1].startsWith('--tw-')) used.set(m[1], p);
      }
    }
    const undefinedTokens = [...used]
      .filter(([t]) => !defined.has(t))
      .map(([t, p]) => `${t} (${p})`);
    expect(undefinedTokens).toEqual([]);
  });
});

describe('global reduced motion (R-TOK-7)', () => {
  const block = (): string => {
    const start = css.search(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/);
    if (start < 0) return '';
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === '{') depth++;
      if (css[i] === '}' && --depth === 0) return css.slice(open, i);
    }
    return '';
  };

  it('has a prefers-reduced-motion: reduce rule in the kit styles', () => {
    expect(block()).not.toBe('');
  });

  it('shortens or stops both animation and transition', () => {
    expect(block()).toMatch(/animation(-duration)?\s*:/);
    expect(block()).toMatch(/transition(-duration)?\s*:/);
  });

  it('applies to every element, forcing the values with !important', () => {
    const universal = block().slice(1, block().indexOf('{', 1));
    expect(universal).toContain('*');
    expect(block()).toContain('!important');
  });

  it('keeps a slow spin on .animate-spin instead of stopping it', () => {
    const spin = block().slice(block().indexOf('.animate-spin'));
    expect(spin).toContain('.animate-spin');
    expect(spin).toContain('!important');
    expect(spin).toMatch(/animation-iteration-count:\s*infinite/);
    const seconds = Number(/animation-duration:\s*([\d.]+)s/.exec(spin)?.[1]);
    expect(seconds).toBeGreaterThan(0.5);
  });
});
