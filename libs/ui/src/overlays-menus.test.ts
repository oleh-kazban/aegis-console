/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

// Source scans for R-MNU-1 to R-MNU-5 (docs-internal/product/overlays-and-modals.md, part C).
// Sources are read with import.meta.glob (libs/ui must not import node:fs).

const raw = import.meta.glob('./{menu,notification-menu,hooks}/*.{ts,tsx}', {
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

const rawSource = (path: string): string => raw[path] ?? '';
const source = (path: string): string => stripComments(rawSource(path));
const count = (text: string, needle: string): number => text.split(needle).length - 1;

const MENUS = ['./menu/FloatingMenu.tsx', './menu/DotsFloatingMenu.tsx'] as const;

describe('menus use the kit Button and one keyboard hook (R-MNU-1, R-MNU-3)', () => {
  it.each(MENUS)('%s renders its trigger with Button, not a hand-written trigger', path => {
    const text = source(path);
    expect(text).toContain("from '../button/Button'");
    expect(text).toMatch(/<Button[\s>]/);
  });

  it.each(MENUS)('%s does not copy the focus ring onto the trigger', path => {
    expect(source(path)).not.toContain('focus-visible:focus-ring');
  });

  it.each(MENUS)('%s does not handle arrow keys itself', path => {
    const text = source(path);
    expect(text).not.toContain('ArrowDown');
    expect(text).not.toContain('ArrowUp');
    expect(text).toContain('useMenuKeyboard');
  });

  it('useMenuKeyboard owns the arrow, Home and End handling and is exported from hooks', () => {
    const text = source('./hooks/useMenuKeyboard.ts');
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
      expect(text).toContain(key);
    }
    expect(source('./hooks/index.ts')).toContain("'./useMenuKeyboard'");
  });

  it('only the trigger-less option buttons remain as raw buttons in the menus', () => {
    for (const path of MENUS) {
      // option rows are role="menuitem*" buttons; any other raw <button is a trigger copy
      const buttons = source(path).match(/<button[\s\S]*?>/g) ?? [];
      for (const tag of buttons) {
        expect(tag).toMatch(/role="menuitem/);
      }
    }
  });
});

describe('menu options are keyed by stable ids (R-MNU-2)', () => {
  it('DotsFloatingMenu keys options by id, not label', () => {
    const text = source('./menu/DotsFloatingMenu.tsx');
    expect(text).toContain('key={option.id}');
    expect(text).not.toContain('key={option.label}');
  });

  it('DotsFloatingMenuOption requires an id', () => {
    expect(source('./menu/FloatingMenu.types.ts')).toMatch(
      /interface DotsFloatingMenuOption \{[^}]*\bid: string;/,
    );
  });

  it('FloatingMenuOption supports disabled and FloatingMenu keys by value', () => {
    expect(source('./menu/FloatingMenu.types.ts')).toMatch(
      /interface FloatingMenuOption<T> \{[^}]*\bdisabled\?: boolean;/,
    );
    expect(source('./menu/FloatingMenu.tsx')).toContain('key={option.value}');
  });
});

describe('NotificationMenu defines the row once (R-MNU-5)', () => {
  const files = [
    './notification-menu/NotificationMenu.tsx',
    './notification-menu/NotificationRow.tsx',
  ];
  const all = files.map(source).join('\n');

  it('has a single NotificationRow component', () => {
    expect(count(all, 'function NotificationRow(')).toBe(1);
    expect(count(all, 'function NotificationItemRow(')).toBe(0);
  });

  it('takes the panel id and ref from usePopup popupProps', () => {
    const text = source('./notification-menu/NotificationMenu.tsx');
    expect(text).toContain('{...popupProps}');
    expect(text).not.toContain('useId');
    expect(text).not.toMatch(/usePopup\([^)]*\bid:/);
  });
});

describe('menu docs and stories state the Select split (R-MNU-4)', () => {
  it.each(['./menu/FloatingMenu.stories.tsx', './menu/DotsFloatingMenu.stories.tsx'])(
    '%s documents form fields versus toolbar choices and has a disabled-option story',
    path => {
      const text = rawSource(path);
      expect(text).toMatch(/docs:\s*\{[\s\S]*description:[\s\S]*Select/);
      expect(text).toContain('form field');
      expect(text).toContain('toolbar');
      expect(text).toMatch(/export const WithDisabledOption\b/);
    },
  );
});
