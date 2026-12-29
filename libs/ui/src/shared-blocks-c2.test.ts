/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

// Source scans for R-BLK-5 to R-BLK-10 (docs-internal/product/ui-foundations.md, part C, round C2).
// Sources are read with import.meta.glob (libs/ui must not import node:fs).
// File paths and names below are the contract the implementation follows.

const kitGlob = import.meta.glob('./**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const webGlob = import.meta.glob('../../../apps/web/src/**/*.{ts,tsx}', {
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

const isProduction = (p: string): boolean =>
  !/\.(test|spec|stories)\.tsx?$/.test(p) && !p.endsWith('.d.ts') && !p.includes('vitest-env');

const kitSources = Object.entries(kitGlob)
  .filter(([p]) => isProduction(p))
  .map(([p, c]) => [p.replace(/^\.\//, '/'), stripComments(c)] as const);

// Stories are development's, but their call sites must migrate too (danger scan only).
const kitStories = Object.entries(kitGlob)
  .filter(([p]) => /\.stories\.tsx?$/.test(p))
  .map(([p, c]) => [p.replace(/^\.\//, '/'), stripComments(c)] as const);

const webSources = Object.entries(webGlob)
  .filter(([p]) => isProduction(p))
  .map(([p, c]) => [p.replace(/^.*apps\/web\/src/, '/web'), stripComments(c)] as const);

const source = (path: string): string =>
  [...kitSources, ...webSources].find(([p]) => p === path)?.[1] ?? '';
const under = (prefix: string): string =>
  kitSources
    .filter(([p]) => p.startsWith(prefix) && !p.endsWith('.types.ts'))
    .map(([, s]) => s)
    .join('\n');
const offenders = (
  sources: readonly (readonly [string, string])[],
  test: (path: string, src: string) => boolean,
): string[] => sources.filter(([p, s]) => test(p, s)).map(([p]) => p);

describe('shared blocks, round C2', () => {
  it('scans a non-trivial number of kit and web sources', () => {
    expect(kitSources.length).toBeGreaterThan(40);
    expect(webSources.length).toBeGreaterThan(40);
  });

  describe('R-BLK-5 tone map', () => {
    const tone = source('/tone/tone.utils.ts');

    it('tone.utils.ts holds all six tones and the three variants', () => {
      for (const word of [
        'default',
        'primary',
        'success',
        'warning',
        'danger',
        'info',
        'subtle',
        'solid',
        'outline',
        'rounded',
        'pill',
      ]) {
        expect(tone, word).toContain(word);
      }
      expect(tone).toContain('--color-status-info-light');
    });

    it('Tag, Notice and the toast read the tone map', () => {
      for (const file of ['/tag/Tag.tsx', '/notice/Notice.tsx', '/toast/CustomToast.tsx']) {
        expect(source(file), file).toMatch(/tone\/tone\.utils/);
      }
    });

    it('the semantic class strings exist only in tone.utils.ts among Tag, StatusTag, Notice and toast', () => {
      const semantic =
        /--color-status-(success|warning|danger|info)-(light|border|fg)|--color-primary-(light|border|fg)/;
      expect(
        offenders(
          kitSources,
          (p, s) =>
            /^\/(tag|status-tag|notice|toast)\//.test(p) &&
            !p.endsWith('.types.ts') &&
            semantic.test(s),
        ),
      ).toEqual([]);
    });

    it('Notice and the toast hold no color token of their own', () => {
      expect(
        offenders(
          kitSources,
          (p, s) => /^\/(notice|toast)\//.test(p) && /--color-status-|--color-primary/.test(s),
        ),
      ).toEqual([]);
    });

    it('StatusTag is composed from Tag', () => {
      expect(source('/status-tag/StatusTag.tsx')).toMatch(/<Tag[\s/>]/);
      expect(source('/status-tag/StatusTag.tsx')).toMatch(/from '\.\.\/tag/);
    });

    it('Tag has no neutral variant left', () => {
      expect(source('/tag/Tag.tsx')).not.toContain("'neutral'");
      expect(Object.entries(kitGlob).find(([p]) => p === './tag/Tag.types.ts')?.[1]).not.toMatch(
        /TagVariant\s*=[^;]*neutral/,
      );
    });

    it('no kit or web source uses Tag variant="neutral"', () => {
      expect(
        offenders([...kitSources, ...webSources], (_, s) =>
          /<Tag\b[^>]*\bvariant=(?:"neutral"|\{'neutral'\})/.test(s),
        ),
      ).toEqual([]);
    });
  });

  describe('R-BLK-6 danger and titleAs', () => {
    it('no Notice call site uses variant="error" (kit, stories, web)', () => {
      const all = [...kitSources, ...kitStories, ...webSources];
      expect(
        offenders(
          all,
          (_, s) =>
            /<Notice\b[^>]*\bvariant=(?:"error"|\{'error'\})/.test(s) ||
            /variant:\s*'error'/.test(s),
        ),
      ).toEqual([]);
    });

    it('no toast type is spelled error (kit, stories, web)', () => {
      const all = [...kitSources, ...kitStories, ...webSources];
      expect(offenders(all, (_, s) => /\btype[:=]\s*\{?["']error["']/.test(s))).toEqual([]);
    });

    it('the Notice and toast types name danger, not error', () => {
      expect(source('/notice/Notice.tsx')).not.toMatch(/'error'/);
      expect(source('/toast/CustomToast.tsx')).not.toMatch(/'error'/);
      expect(source('/toast/toast.utils.tsx')).toMatch(/type: 'danger'/);
    });

    it('Notice, Card and EmptyState share the titleAs prop', () => {
      for (const file of ['/notice/Notice.tsx', '/card/Card.tsx', '/empty-state/EmptyState.tsx']) {
        expect(source(file), file).toContain('titleAs');
      }
      expect(offenders(kitSources, (_, s) => s.includes('titleLevel'))).toEqual([]);
      expect(offenders(webSources, (_, s) => s.includes('titleLevel'))).toEqual([]);
    });
  });

  describe('R-BLK-7 one Loader', () => {
    const LOADER_USERS_KIT = ['/button/Button.tsx', '/autosuggest/Autosuggest.tsx'];
    const LOADER_USERS_WEB = [
      '/web/features/faq/FaqModal.tsx',
      '/web/components/layout/RootFallback.tsx',
      '/web/features/steam/components/SteamDiagnosticsModal.tsx',
    ];

    it('Button and Autosuggest render the Loader', () => {
      for (const file of LOADER_USERS_KIT) {
        expect(source(file), file).toMatch(/<Loader[\s/>]/);
      }
    });

    it('FaqModal, RootFallback and SteamDiagnosticsModal render the Loader', () => {
      for (const file of LOADER_USERS_WEB) {
        expect(source(file), file).toMatch(/<Loader[\s/>]/);
      }
    });

    it('Loader2 from lucide-react is only imported inside the loader folder', () => {
      expect(
        offenders(kitSources, (p, s) => !p.startsWith('/loader/') && /\bLoader2\b/.test(s)),
      ).toEqual([]);
      expect(offenders(webSources, (_, s) => /\bLoader2\b/.test(s))).toEqual([]);
    });

    it('no hand-built spinner ring in the kit outside the loader folder or in the web fallbacks', () => {
      expect(
        offenders(kitSources, (p, s) => !p.startsWith('/loader/') && s.includes('animate-spin')),
      ).toEqual([]);
      expect(LOADER_USERS_WEB.filter(file => source(file).includes('animate-spin'))).toEqual([]);
    });

    it('Loader takes its color from currentColor and offers a decorative mode', () => {
      expect(under('/loader/')).not.toContain('--color-primary');
      const types = kitGlob['./loader/Loader.types.ts'];
      expect(types).toMatch(/decorative\?:\s*boolean/);
      expect(types).toMatch(/variant\?:/);
    });
  });

  describe('R-BLK-8 compact EmptyState', () => {
    it('EmptyState has a compact prop', () => {
      expect(kitGlob['./empty-state/EmptyState.types.ts']).toMatch(/compact\?:\s*boolean/);
    });

    it('TableEmpty and the NotificationMenu empty state render EmptyState compact', () => {
      for (const file of ['/table/Table.tsx', '/notification-menu/NotificationMenu.tsx']) {
        expect(source(file), file).toMatch(/<EmptyState\b[^>]*\bcompact\b/);
      }
    });

    it('neither keeps its own icon circle', () => {
      for (const file of ['/table/Table.tsx', '/notification-menu/NotificationMenu.tsx']) {
        expect(source(file), file).not.toContain('rounded-full bg-[var(--color-surface-subtle)]');
      }
    });
  });

  describe('R-BLK-9 no fixed test ids', () => {
    it('no kit source hard-codes a data-testid value', () => {
      expect(offenders(kitSources, (_, s) => /data-testid=(?:"|\{\s*['"`])/.test(s))).toEqual([]);
    });
  });

  describe('R-BLK-10 message provider', () => {
    it('messages/ exports the defaults, the provider and the hook', () => {
      const index = source('/messages/index.ts');
      for (const name of ['defaultMessages', 'UiMessagesProvider', 'useUiMessages']) {
        expect(index, name).toContain(name);
      }
    });

    it('the lib index exports the message provider', () => {
      const index = source('/index.ts');
      for (const name of ['defaultMessages', 'UiMessagesProvider', 'useUiMessages']) {
        expect(index, name).toContain(name);
      }
    });

    // Allowlist: add a file here only with a reason. Today nothing is allowed: every aria-label
    // literal in the kit is a user-facing English string. Not scanned (R13 / later rounds):
    // English `placeholder`/`emptyText`/`...Label` prop defaults and JSX text, which stay
    // overridable through props.

    const ENGLISH_ARIA = [
      /aria-label=["'][A-Za-z]/,
      /aria-label=\{\s*[`'"]/,
      /aria-label=\{[^}]*(\?\?|\|\|)\s*['"`][A-Za-z]/,
      /'aria-label':\s*\w+\s*=\s*['"]/,
      /\bariaLabel\s*=\s*['"]/,
      /'Remove tag'|`Remove \$\{/,
    ];

    it('no kit source outside messages/ holds a raw English aria-label literal', () => {
      expect(
        offenders(
          kitSources,
          (p, s) => !p.startsWith('/messages/') && ENGLISH_ARIA.some(re => re.test(s)),
        ),
      ).toEqual([]);
    });
  });
});
