/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import fontsCss from './fonts.css?raw';

// TD-02: fonts are bundled from Fontsource, not loaded from Google Fonts.
// Sources are read with import.meta.glob (libs/ui must not import node:fs).

const GOOGLE_FONTS = /fonts\.(googleapis|gstatic)\.com/;

const webSources = import.meta.glob(
  ['../../../../apps/web/index.html', '../../../../apps/web/src/**/*.css'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const uiCss = import.meta.glob('../**/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const fontsource = import.meta.glob('../../../../node_modules/@fontsource/*/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const importedFontCss = (): string =>
  [...fontsCss.matchAll(/@import\s+(?:url\()?['"]@fontsource\/([^'"]+)['"]/g)]
    .map(m => fontsource[`../../../../node_modules/@fontsource/${m[1]}`] ?? '')
    .join('\n');

interface Face {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
}

const REQUIRED_FACES: Face[] = [
  ...[300, 400, 500, 600, 700].map((weight): Face => ({
    family: 'Inter',
    weight,
    style: 'normal',
  })),
  ...[400, 500, 600].map((weight): Face => ({ family: 'IBM Plex Mono', weight, style: 'normal' })),
  { family: 'IBM Plex Mono', weight: 400, style: 'italic' },
];

// Latin: U+0000-00FF; Cyrillic: U+0400-045F (Ukrainian letters included).
const LATIN_START = 'U+0000-00FF';
const CYRILLIC = 'U+0400-045F';

const facesFor = (css: string, face: Face): string[] =>
  (css.match(/@font-face\s*\{[^}]*\}/g) ?? []).filter(
    block =>
      block.includes(`font-family: '${face.family}'`) &&
      block.includes(`font-weight: ${face.weight};`) &&
      block.includes(`font-style: ${face.style};`),
  );

const cssVar = (name: string): string =>
  fontsCss.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]?.trim() ?? '';

describe('fonts are served from the app bundle (TD-02)', () => {
  it('finds the web entry HTML and the stylesheets to check', () => {
    expect(Object.keys(webSources).some(p => p.endsWith('/apps/web/index.html'))).toBe(true);
    expect(Object.keys(uiCss).some(p => p.endsWith('fonts.css'))).toBe(true);
  });

  it('loads nothing from Google Fonts in apps/web HTML or stylesheets', () => {
    const offenders = Object.entries(webSources)
      .filter(([, src]) => GOOGLE_FONTS.test(src))
      .map(([p]) => p);
    expect(offenders).toEqual([]);
  });

  it('loads nothing from Google Fonts in libs/ui stylesheets', () => {
    const offenders = Object.entries(uiCss)
      .filter(([, src]) => GOOGLE_FONTS.test(src))
      .map(([p]) => p);
    expect(offenders).toEqual([]);
  });

  it('imports only installed Fontsource stylesheets', () => {
    const imports = [...fontsCss.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)].map(m => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    const missing = imports.filter(
      i => !i.startsWith('@fontsource/') || !(`../../../../node_modules/${i}` in fontsource),
    );
    expect(missing).toEqual([]);
  });

  it.each(REQUIRED_FACES)(
    'bundles $family $weight $style with Latin and Cyrillic coverage',
    face => {
      const faces = facesFor(importedFontCss(), face);
      expect(faces.some(block => block.includes(LATIN_START))).toBe(true);
      expect(faces.some(block => block.includes(CYRILLIC))).toBe(true);
    },
  );

  it('serves the font files from the package, not a remote host', () => {
    const urls = [...importedFontCss().matchAll(/url\(([^)]+)\)/g)].map(m => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter(u => /^['"]?(https?:)?\/\//.test(u))).toEqual([]);
  });

  it("keeps 'Inter' as the first family of --font-sans", () => {
    expect(cssVar('--font-sans')).toMatch(/^'Inter',/);
  });

  it("keeps 'IBM Plex Mono' as the first family of --font-mono", () => {
    expect(cssVar('--font-mono')).toMatch(/^'IBM Plex Mono',/);
  });
});
