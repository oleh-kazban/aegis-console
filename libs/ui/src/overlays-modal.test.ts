/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import fontsCss from './styles/fonts.css?raw';
import keyframesCss from './styles/keyframes.css?raw';
import themeCss from './styles/theme.css?raw';
import themesCss from './styles/themes.css?raw';

// Source scans for R-MOD-1 and R-MOD-3 to R-MOD-11 (docs-internal/product/overlays-and-modals.md, part A).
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
const webSources = Object.entries(webGlob)
  .filter(([p]) => isProduction(p))
  .map(([p, c]) => [p.replace(/^.*apps\/web\/src/, '/web'), stripComments(c)] as const);

const source = (path: string): string =>
  [...kitSources, ...webSources].find(([p]) => p === path)?.[1] ?? '';
const offenders = (
  sources: readonly (readonly [string, string])[],
  test: (path: string, src: string) => boolean,
): string[] => sources.filter(([p, s]) => test(p, s)).map(([p]) => p);
const hasKitFile = (path: string): boolean => Object.keys(kitGlob).includes(`.${path}`);
const hasWebFile = (path: string): boolean =>
  Object.keys(webGlob).some(p => p.endsWith(`/apps/web/src${path}`));

const WEB_MODALS = [
  '/web/features/maintenance/components/StopServerDialog.tsx',
  '/web/features/mods/components/AddModModal.tsx',
  '/web/features/mods/components/EditModModal.tsx',
  '/web/features/mods/components/ExportPresetModal.tsx',
  '/web/features/mods/components/ImportModsModal.tsx',
  '/web/features/server-settings/CreateServerModal.tsx',
  '/web/features/steam/components/SteamDiagnosticsModal.tsx',
  '/web/features/steam/components/SteamGuardChallengeModal.tsx',
  '/web/features/faq/FaqModal.tsx',
] as const;

const TOKEN_LITERALS = [
  /rgba?\(|hsla?\(/,
  /#[0-9a-fA-F]{3,8}\b/,
  /\b(?:bg|text|border|shadow|ring|fill|stroke)-(?:black|white)\b/,
];
const hasColorLiteral = (src: string): boolean => TOKEN_LITERALS.some(re => re.test(src));

describe('overlays and modals, part A', () => {
  it('scans a non-trivial number of kit and web sources', () => {
    expect(kitSources.length).toBeGreaterThan(40);
    expect(webSources.length).toBeGreaterThan(40);
  });

  describe('R-MOD-1 one Modal in the kit', () => {
    it('has the modal folder with component, types and index', () => {
      for (const file of ['/modal/Modal.tsx', '/modal/Modal.types.ts', '/modal/index.ts']) {
        expect(hasKitFile(file), file).toBe(true);
      }
    });

    it('opens the native dialog with showModal and renders a <dialog>', () => {
      const modal = source('/modal/Modal.tsx');
      expect(modal).toMatch(/<dialog[\s>]/);
      expect(modal).toContain('showModal');
    });

    it('exports Modal and its props type from the lib index', () => {
      const index = source('/index.ts');
      expect(index).toMatch(/\bModal\b/);
      expect(index).toMatch(/from '\.\/modal'/);
    });

    it('Modal.types.ts declares the agreed props', () => {
      const types = kitGlob['./modal/Modal.types.ts'] ?? '';
      for (const prop of [
        'title',
        'description',
        'icon',
        'size',
        'onClose',
        'isBusy',
        'footer',
        'initialFocusRef',
        'role',
        'className',
        'children',
      ]) {
        expect(types, prop).toMatch(new RegExp(`\\b${prop}\\??:`));
      }
      expect(types).toMatch(/'sm'/);
      expect(types).toMatch(/'md'/);
      expect(types).toMatch(/'lg'/);
      expect(types).not.toMatch(/\bopen\??:/);
    });

    it('defaultMessages source holds the modal.close key', () => {
      expect(kitGlob['./messages/defaultMessages.ts']).toMatch(/modal:\s*\{\s*close:/);
    });

    it('only the Modal renders a <dialog> in the kit', () => {
      expect(
        offenders(kitSources, (p, s) => !p.startsWith('/modal/') && /<dialog[\s>]/.test(s)),
      ).toEqual([]);
    });
  });

  describe('R-MOD-3 scroll lock is one global style rule', () => {
    const css = [fontsCss, themesCss, themeCss, keyframesCss]
      .map(c => c.replace(/\/\*[\s\S]*?\*\//g, ''))
      .join('\n');

    it('hides the body overflow while a dialog is open', () => {
      expect(css).toMatch(
        /body:has\(\s*dialog\[open\]\s*\)\s*\{[^}]*(?:overflow\s*:\s*hidden|@apply[^;}]*overflow-hidden)/,
      );
    });

    it('no kit or web source locks the scroll in code', () => {
      expect(
        offenders([...kitSources, ...webSources], (_, s) =>
          /body\.style\.overflow|document\.body\.style|overflow\s*=\s*['"]hidden/.test(s),
        ),
      ).toEqual([]);
    });
  });

  describe('R-MOD-5 the panel uses tokens only', () => {
    it('no color literal in the modal or confirmation sources', () => {
      expect(
        offenders(
          kitSources,
          (p, s) =>
            (p.startsWith('/modal/') || p.startsWith('/confirmation/')) && hasColorLiteral(s),
        ),
      ).toEqual([]);
    });

    it('the Modal panel and backdrop read border, shadow and scrim tokens', () => {
      const modal = source('/modal/Modal.tsx');
      expect(modal).toContain('--color-border');
      expect(modal).toContain('--shadow');
      expect(modal).toMatch(/backdrop:/);
    });
  });

  describe('R-MOD-8 confirmations share one shell on top of Modal', () => {
    it('ConfirmDialogShell is built on Modal with an alertdialog role and the VariantIcon', () => {
      const shell = source('/confirmation/ConfirmDialogShell.tsx');
      expect(shell).toMatch(/<Modal[\s>]/);
      expect(shell).toContain('alertdialog');
      expect(shell).toContain('VariantIcon');
    });

    it('Confirmation and KeywordConfirmation render the shell and no dialog of their own', () => {
      for (const file of [
        '/confirmation/Confirmation.tsx',
        '/confirmation/KeywordConfirmation.tsx',
      ]) {
        expect(source(file), file).toMatch(/<ConfirmDialogShell[\s>]/);
        expect(source(file), file).not.toMatch(/<dialog[\s>]/);
      }
    });

    it('the old dialog lifecycle hook is gone', () => {
      expect(hasKitFile('/confirmation/useDialogLifecycle.ts')).toBe(false);
      expect(
        offenders([...kitSources, ...webSources], (_, s) => s.includes('useDialogLifecycle')),
      ).toEqual([]);
    });

    it('no confirmation source closes the dialog by itself', () => {
      expect(
        offenders(
          kitSources,
          (p, s) => p.startsWith('/confirmation/') && /\.close\(|closeDialog/.test(s),
        ),
      ).toEqual([]);
    });
  });

  describe('R-MOD-11 stories exist', () => {
    it.each([
      '/modal/Modal.stories.tsx',
      '/confirmation/Confirmation.stories.tsx',
      '/confirmation/KeywordConfirmation.stories.tsx',
    ])('has %s', file => {
      expect(hasKitFile(file)).toBe(true);
    });
  });

  describe('R-MOD-7 the nine app modals use Modal', () => {
    it.each(WEB_MODALS)('%s renders <Modal> and no hand-made dialog', file => {
      const src = source(file);
      expect(src).toMatch(/<Modal[\s>]/);
      expect(src).toMatch(/\bModal\b[^;]*from '@aegis\/ui'|from '@aegis\/ui'/);
      expect(src).not.toMatch(/role="dialog"/);
      expect(src).not.toMatch(/role="alertdialog"/);
      expect(src).not.toContain('useModalDialog');
      expect(src).not.toMatch(/<dialog[\s>]/);
    });

    it('useModalDialog and its test are deleted and not exported', () => {
      expect(hasWebFile('/core/layout/useModalDialog.ts')).toBe(false);
      expect(hasWebFile('/core/layout/useModalDialog.test.tsx')).toBe(false);
      expect(offenders(webSources, (_, s) => s.includes('useModalDialog'))).toEqual([]);
    });

    it('the stacked-dialog workaround is gone', () => {
      expect(
        offenders([...kitSources, ...webSources], (_, s) => s.includes('hasStackedDialog')),
      ).toEqual([]);
    });
  });
});
