/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import themeCss from './styles/theme.css?raw';
import themesCss from './styles/themes.css?raw';

// Source scans for R-TOP-1 to R-TOP-7 (docs-internal/product/overlays-and-modals.md, part B).
// Sources are read with import.meta.glob (libs/ui must not import node:fs).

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

const source = (path: string): string => kitSources.find(([p]) => p === path)?.[1] ?? '';
const offenders = (
  sources: readonly (readonly [string, string])[],
  test: (path: string, src: string) => boolean,
): string[] => sources.filter(([p, s]) => test(p, s)).map(([p]) => p);
const hasKitFile = (path: string): boolean => Object.keys(kitGlob).includes(`.${path}`);

const POPUP_FILES: Record<string, string> = {
  '/select/Select.tsx': '/select/SelectPopup.tsx',
  '/tag-input/TagInput.tsx': '/tag-input/SuggestionsPopup.tsx',
};

const POPUP_COMPONENTS = [
  '/select/Select.tsx',
  '/autosuggest/Autosuggest.tsx',
  '/date-picker/DatePicker.tsx',
  '/tag-input/TagInput.tsx',
  '/tag-input/TagSelect.tsx',
  '/menu/FloatingMenu.tsx',
  '/menu/DotsFloatingMenu.tsx',
  '/notification-menu/NotificationMenu.tsx',
  '/table/TableColumnVisibility.tsx',
] as const;

describe('overlays and modals, part B', () => {
  describe('R-TOP-1 one overlay host', () => {
    it('has the overlay-host folder with an index', () => {
      expect(hasKitFile('/overlay-host/index.ts')).toBe(true);
      const index = source('/overlay-host/index.ts');
      expect(index).toContain('registerModalHost');
      expect(index).toContain('useOverlayHost');
    });

    it('Modal registers its dialog with the host', () => {
      expect(source('/modal/Modal.tsx')).toContain('registerModalHost');
    });

    it('only the host, PopupSurface, Toaster and Tooltip call createPortal', () => {
      const allowed = [
        '/overlay-host/',
        '/popup/PopupSurface.tsx',
        '/toast/Toaster.tsx',
        '/tooltip/Tooltip.tsx',
      ];
      expect(
        offenders(
          kitSources,
          (p, s) => !allowed.some(a => p.startsWith(a)) && /\bcreatePortal\s*\(/.test(s),
        ),
      ).toEqual([]);
    });

    it.each(['/popup/PopupSurface.tsx', '/toast/Toaster.tsx', '/tooltip/Tooltip.tsx'])(
      '%s takes its parent from the overlay host, not document.body',
      file => {
        const src = source(file);
        expect(src).toContain('useOverlayHost');
        expect(src).not.toContain('document.body');
      },
    );

    it.each(POPUP_COMPONENTS)('%s does not portal into document.body', file => {
      expect(source(file)).not.toContain('document.body');
      expect(source(file)).not.toMatch(/\bcreatePortal\b/);
    });
  });

  describe('R-TOP-2 and R-TOP-3 stacking tokens', () => {
    it('no source sets a z-index of 9999', () => {
      expect(
        offenders(
          [...kitSources, ...webSources],
          (_, s) => /z-?index\s*[:=]\s*['"]?9999|z-\[9999\]/i.test(s) || /zIndex:\s*9999/.test(s),
        ),
      ).toEqual([]);
    });

    it('the Toaster container uses the --z-toast token', () => {
      expect(source('/toast/Toaster.tsx')).toContain('--z-toast');
    });

    it('the z-popup, z-toast and z-modal tokens stay defined', () => {
      const css = `${themeCss}\n${themesCss}`;
      for (const token of ['--z-popup', '--z-toast', '--z-modal']) {
        expect(css, token).toContain(token);
      }
    });
  });

  describe('R-TOP-5 toast title', () => {
    it('CustomToast renders no heading element', () => {
      expect(source('/toast/CustomToast.tsx')).not.toMatch(/<h[1-6][\s>]/);
    });
  });

  describe('R-TOP-6 tooltip', () => {
    it('has one constants module with the two delays', () => {
      expect(hasKitFile('/tooltip/tooltip.constants.ts')).toBe(true);
      const constants = source('/tooltip/tooltip.constants.ts');
      expect(constants).toMatch(/export const TOOLTIP_OPEN_DELAY_MS\s*=\s*250\b/);
      expect(constants).toMatch(/export const TOOLTIP_CLOSE_DELAY_MS\s*=\s*100\b/);
    });

    it('Tooltip uses the constants, no trigger span and no literal delay', () => {
      const tooltip = source('/tooltip/Tooltip.tsx');
      expect(tooltip).toContain('TOOLTIP_OPEN_DELAY_MS');
      expect(tooltip).toContain('TOOLTIP_CLOSE_DELAY_MS');
      expect(tooltip).not.toMatch(/<span[\s>]/);
      expect(tooltip).not.toMatch(/delay\s*=\s*250\b/);
      expect(tooltip).not.toMatch(/,\s*100\s*\)/);
    });
  });

  describe('R-TOP-7 usePopup props', () => {
    it.each(POPUP_COMPONENTS)('%s spreads triggerProps and popupProps', file => {
      const src = source(file);
      // These controls keep the popup element in a sibling file.
      const popupSrc = file in POPUP_FILES ? source(POPUP_FILES[file]) : src;
      expect(src).toMatch(/\.\.\.triggerProps\b/);
      expect(popupSrc).toMatch(/\.\.\.popupProps\b/);
    });

    it.each(POPUP_COMPONENTS)('%s no longer sets aria-controls itself', file => {
      const src = source(file);
      expect(src).not.toMatch(/aria-controls\s*=/);
    });

    it('usePopup returns triggerProps and popupProps', () => {
      const hook = source('/hooks/usePopup.ts');
      expect(hook).toContain('triggerProps');
      expect(hook).toContain('popupProps');
    });
  });
});
