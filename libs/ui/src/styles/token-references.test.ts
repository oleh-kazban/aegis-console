/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

// R-GRD-5 (docs-internal/product/guardrails.md): every var(--name) in libs/ui and apps/web production
// code must name a custom property that a stylesheet in libs/ui or apps/web defines.
// Assumption: a property set inline from code (style={{ '--name': value }}) also counts as
// defined, because the component that sets it is the one that reads it (Loader).

const kitSources = import.meta.glob(
  [
    '../**/*.{ts,tsx,css}',
    '!../**/*.{test,spec,stories}.{ts,tsx}',
    '!../**/{__tests__,__fixtures__,__mocks__}/**',
    '!../**/*.d.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const webSources = import.meta.glob(
  [
    '../../../../apps/web/src/**/*.{ts,tsx,css}',
    '!../../../../apps/web/src/**/*.{test,spec,stories}.{ts,tsx}',
    '!../../../../apps/web/src/**/{__tests__,__fixtures__,__mocks__}/**',
    '!../../../../apps/web/src/**/*.d.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');

/** Custom properties a stylesheet declares (`--name:`) or code sets inline (`'--name':`). */
function definedProperties(sources: Record<string, string>): Set<string> {
  const defined = new Set<string>();
  for (const [file, text] of Object.entries(sources)) {
    if (file.endsWith('.css')) {
      // Declarations sit between `{`, `;` and `}`: `--name: value`.
      for (const part of stripComments(text).split(/[{};]/)) {
        const declaration = part.trim();
        if (declaration.startsWith('--') && declaration.includes(':')) {
          defined.add(declaration.slice(0, declaration.indexOf(':')).trim());
        }
      }
    } else {
      for (const match of text.matchAll(/['"](--[\w-]+)['"]\s*:/g)) defined.add(match[1]);
    }
  }
  return defined;
}

/** `file: --name` for every var(--name) whose name is not defined. */
function undefinedReferences(sources: Record<string, string>): string[] {
  const defined = definedProperties(sources);
  const found: string[] = [];
  for (const [file, text] of Object.entries(sources)) {
    for (const match of stripComments(text).matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (!defined.has(match[1])) found.push(`${file}: ${match[1]}`);
    }
  }
  return found;
}

describe('R-GRD-5: var(--name) references a defined token', () => {
  it('scans the kit and the web sources, theme.css included', () => {
    expect(Object.keys(kitSources).some(p => p.endsWith('theme.css'))).toBe(true);
    expect(Object.keys(kitSources).some(p => p.endsWith('/loader/Loader.tsx'))).toBe(true);
    expect(Object.keys(kitSources).some(p => p.endsWith('.test.ts'))).toBe(false);
    expect(Object.keys(webSources).some(p => p.endsWith('/apps/web/src/styles/theme.css'))).toBe(
      true,
    );
  });

  it('finds no var(--name) in libs/ui or apps/web that no stylesheet defines', () => {
    expect(undefinedReferences({ ...kitSources, ...webSources })).toEqual([]);
  });

  it('reports a var(--name) in a component that no stylesheet defines', () => {
    const sources = {
      'theme.css': ':root { --color-text-main: #fff; }',
      'Fake.tsx': '<div className="text-[var(--color-text-mian)]" />',
    };

    expect(undefinedReferences(sources)).toEqual(['Fake.tsx: --color-text-mian']);
  });

  it('reports a var(--name) in a stylesheet that no stylesheet defines', () => {
    const sources = {
      'theme.css': ':root { --color-a: #fff; }',
      'module.css': '.x { color: var(--color-b); }',
    };

    expect(undefinedReferences(sources)).toEqual(['module.css: --color-b']);
  });

  it('accepts a var(--name) defined in any stylesheet, not only theme.css', () => {
    const sources = {
      'theme.css': ':root { --color-a: #fff; }',
      'apps/web/src/styles/extra.css': ':root { --sidebar-width: 16rem; }',
      'Fake.tsx': '<div className="w-[var(--sidebar-width)] text-[var(--color-a)]" />',
    };

    expect(undefinedReferences(sources)).toEqual([]);
  });

  it('does not count a definition that only appears in a comment', () => {
    const sources = {
      'theme.css': '/* --color-gone: #000; */ :root { --color-a: #fff; }',
      'Fake.tsx': '<div className="text-[var(--color-gone)]" />',
    };

    expect(undefinedReferences(sources)).toEqual(['Fake.tsx: --color-gone']);
  });

  it('does not count a usage in code as a definition', () => {
    const sources = {
      'theme.css': ':root { --color-a: #fff; }',
      'Fake.tsx': "const style = { color: 'var(--color-b)' };",
    };

    expect(undefinedReferences(sources)).toEqual(['Fake.tsx: --color-b']);
  });
});
