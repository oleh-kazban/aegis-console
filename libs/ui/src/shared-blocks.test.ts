/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

// Source scans for R-BLK-1 to R-BLK-4 (docs-internal/product/ui-foundations.md, part C).
// Sources are read with import.meta.glob (libs/ui must not import node:fs).

const kitGlob = import.meta.glob('./**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const stripComments = (s: string): string =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('//'))
    .join('\n');

const kitSources = Object.entries(kitGlob)
  .filter(
    ([p]) =>
      !/\.(test|spec|stories)\.tsx?$/.test(p) && !p.endsWith('.d.ts') && !p.includes('vitest-env'),
  )
  .map(([p, c]) => [p.replace(/^\.\//, '/'), stripComments(c)] as const);

const source = (path: string): string => kitSources.find(([p]) => p === path)?.[1] ?? '';
const under = (prefix: string): string =>
  kitSources
    .filter(([p]) => p.startsWith(prefix) && !p.endsWith('.types.ts'))
    .map(([, s]) => s)
    .join('\n');
const offenders = (test: (path: string, src: string) => boolean): string[] =>
  kitSources.filter(([p, s]) => test(p, s)).map(([p]) => p);

describe('shared blocks', () => {
  it('scans a non-trivial number of kit sources', () => {
    expect(kitSources.length).toBeGreaterThan(40);
  });

  it('no kit source uses customClassName', () => {
    expect(offenders((_, s) => s.includes('customClassName'))).toEqual([]);
  });

  it("no kit source copies the ref merge ('current' in)", () => {
    expect(offenders((_, s) => s.includes("'current' in"))).toEqual([]);
  });

  it('the hooks index exports useMergedRef', () => {
    expect(source('/hooks/index.ts')).toContain('useMergedRef');
  });

  it('the lib index exports the new blocks', () => {
    const index = source('/index.ts');
    for (const name of ['useMergedRef', 'FormField', 'PopupSurface', 'OptionRow']) {
      expect(index, name).toContain(name);
    }
  });

  // Allowlist: add a file here only with a reason.
  const SHADOW_ALLOWLIST: string[] = [
    // Small hint bubble, not a popup panel; it uses the same dropdown shadow token.
    '/tooltip/Tooltip.tsx',
  ];

  it('the dropdown shadow is only built inside popup/PopupSurface.tsx', () => {
    expect(
      offenders(
        (p, s) =>
          s.includes('shadow-[var(--shadow-dropdown)]') &&
          p !== '/popup/PopupSurface.tsx' &&
          !SHADOW_ALLOWLIST.includes(p),
      ),
    ).toEqual([]);
  });

  it('PopupSurface itself uses the dropdown shadow', () => {
    expect(source('/popup/PopupSurface.tsx')).toContain('shadow-[var(--shadow-dropdown)]');
  });

  it('every popup control renders PopupSurface', () => {
    const controls = [
      '/select/',
      '/autosuggest/',
      '/date-picker/',
      '/tag-input/SuggestionsPopup.tsx',
      '/tag-input/TagSelect.tsx',
      '/menu/FloatingMenu.tsx',
      '/menu/DotsFloatingMenu.tsx',
    ];
    expect(controls.filter(c => !under(c).includes('<PopupSurface'))).toEqual([]);
  });

  it('every list control renders OptionRow', () => {
    const controls = [
      '/select/',
      '/autosuggest/',
      '/tag-input/SuggestionsPopup.tsx',
      '/tag-input/TagSelect.tsx',
    ];
    expect(controls.filter(c => !under(c).includes('<OptionRow'))).toEqual([]);
  });

  it('field controls use FormField and controlSurfaceClasses', () => {
    const controls = [
      '/input/Input.tsx',
      '/select/',
      '/autosuggest/',
      '/date-picker/',
      '/tag-input/TagInput.tsx',
      '/tag-input/TagSelect.tsx',
    ];
    const missing = controls.filter(c => {
      const text = under(c);
      return !(text.includes('<FormField') && text.includes('controlSurfaceClasses('));
    });
    expect(missing).toEqual([]);
  });

  it('Checkbox, Toggle and FileUploader use FormField', () => {
    const files = [
      '/checkbox/Checkbox.tsx',
      '/toggle/Toggle.tsx',
      '/file-uploader/FileUploader.tsx',
    ];
    expect(files.filter(f => !source(f).includes('<FormField'))).toEqual([]);
  });

  it('Loader, Tag, StatusTag and ProgressBar accept className', () => {
    const files = [
      '/loader/Loader.types.ts',
      '/tag/Tag.types.ts',
      '/status-tag/StatusTag.types.ts',
      '/progress-bar/ProgressBar.types.ts',
    ];
    expect(files.filter(f => !/className\??:/.test(source(f)))).toEqual([]);
  });
});
