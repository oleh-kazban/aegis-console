import { ESLint } from 'eslint';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// R-GRD-1, R-GRD-3, R-GRD-4 (docs-internal/product/guardrails.md): the repo's real eslint.config.js must
// reject the patterns below. Each case lints a fake file at a path inside libs/ui or apps/web, so
// the file globs of the config are tested too. The rule names are the developer's choice; the
// cases assert on the message text (it must name the class, prop or attribute).

const workspaceRoot = path.resolve(import.meta.dirname, '../../..');

const UI_FILE = 'libs/ui/src/fake/Fake.tsx';
const UI_TEST_FILE = 'libs/ui/src/fake/Fake.test.tsx';
const UI_STORY_FILE = 'libs/ui/src/fake/Fake.stories.tsx';
const WEB_FILE = 'apps/web/src/features/fake/Fake.tsx';
const WEB_SPEC_FILE = 'apps/web/src/features/fake/Fake.spec.tsx';

let eslint: ESLint;

// ESLint calls are slow under full coverage load; the first one also loads the config.
vi.setConfig({ testTimeout: 30_000 });

beforeAll(async () => {
  eslint = new ESLint({ cwd: workspaceRoot, overrideConfigFile: 'eslint.config.js' });
  await eslint.lintText('export const warm = 1;\n', { filePath: UI_FILE });
}, 60_000);

async function lint(code: string, filePath: string): Promise<ESLint.LintResult> {
  const [result] = await eslint.lintText(code, { filePath });
  return result;
}

function messagesMentioning(result: ESLint.LintResult, text: string): string[] {
  return result.messages
    .filter(m => m.severity === 2 && m.message.includes(text))
    .map(m => `${m.ruleId}: ${m.message}`);
}

function component(jsx: string): string {
  return `export function Fake() {\n  return ${jsx};\n}\n`;
}

describe('R-GRD-1: Tailwind arbitrary values', () => {
  it('rejects text-[11px] in libs/ui production code', async () => {
    const result = await lint(component('<div className="text-[11px]" />'), UI_FILE);

    expect(result.errorCount).toBeGreaterThan(0);
    expect(messagesMentioning(result, 'text-[11px]')).not.toHaveLength(0);
  });

  it('rejects w-[320px] in apps/web production code', async () => {
    const result = await lint(component('<div className="flex w-[320px]" />'), WEB_FILE);

    expect(result.errorCount).toBeGreaterThan(0);
    expect(messagesMentioning(result, 'w-[320px]')).not.toHaveLength(0);
  });

  it('rejects an arbitrary value inside a className template literal', async () => {
    const code =
      'export function Fake({ className }: { className: string }) {\n' +
      '  return <div className={`gap-1 p-[3px] ${className}`} />;\n' +
      '}\n';
    const result = await lint(code, UI_FILE);

    expect(messagesMentioning(result, 'p-[3px]')).not.toHaveLength(0);
  });

  it('rejects an arbitrary value placed after an allowed variant selector', async () => {
    const result = await lint(component('<div className="data-[state=open]:w-[10px]" />'), UI_FILE);

    expect(messagesMentioning(result, 'w-[10px]')).not.toHaveLength(0);
  });

  it('allows a CSS variable value [var(--...)]', async () => {
    const result = await lint(
      component('<div className="text-[var(--color-text-main)] bg-[var(--color-surface)]" />'),
      UI_FILE,
    );

    expect(result.messages).toEqual([]);
  });

  it.each([
    'has-[:checked]:bg-surface',
    'data-[state=open]:opacity-100',
    'aria-[invalid=true]:border-danger',
    'group-[.is-open]:block',
    'peer-[:focus]:ring-2',
  ])('allows the variant selector %s', async variant => {
    const result = await lint(component(`<div className="${variant}" />`), UI_FILE);

    expect(result.messages).toEqual([]);
  });

  it.each([
    ['!w-[1px]', 'w-[1px]'],
    ['w-[1px]!', 'w-[1px]'],
    ['-mt-[3px]', 'mt-[3px]'],
    ['[mask-type:luminance]', '[mask-type:luminance]'],
    ['bg-black/[0.5]', '[0.5]'],
    ['bg-[var(--a)]/[0.5]', '[0.5]'],
  ])('rejects %s (important, negative, arbitrary property, opacity)', async (cls, mention) => {
    const result = await lint(component(`<div className="${cls}" />`), UI_FILE);

    expect(messagesMentioning(result, mention)).not.toHaveLength(0);
  });

  it.each([
    ["import { cn } from '../utils/cn';", 'cn'],
    ["import clsx from 'clsx';", 'clsx'],
  ])('rejects an arbitrary value in %s call arguments', async (importLine, fn) => {
    const code = `${importLine}\n\nexport const fakeClasses = ${fn}('flex', 'p-[3px]');\n`;
    const result = await lint(code, UI_FILE);

    expect(messagesMentioning(result, 'p-[3px]')).not.toHaveLength(0);
  });

  it.each([
    'bg-black/[var(--x)]',
    'bg-[var(--a)]/50',
    'text-[length:var(--x)]',
    'bg-[color:var(--x)]',
  ])('allows the CSS variable form %s', async cls => {
    const result = await lint(component(`<div className="${cls}" />`), UI_FILE);

    expect(result.messages).toEqual([]);
  });

  it('allows bracket strings that are not classes', async () => {
    const code =
      'export function findTabs(root: HTMLElement) {\n' +
      '  return root.querySelectorAll(\'[role="tab"]\');\n}\n\n' +
      'export function warn(message: string) {\n' +
      "  console.warn('[LocalStorage]', message);\n}\n";
    const result = await lint(code, UI_FILE);

    expect(result.messages).toEqual([]);
  });

  it('allows a plain class with no brackets', async () => {
    const result = await lint(component('<div className="text-caption w-full" />'), WEB_FILE);

    expect(result.messages).toEqual([]);
  });

  it.each([UI_TEST_FILE, WEB_SPEC_FILE, UI_STORY_FILE])(
    'does not check arbitrary values in %s',
    async filePath => {
      const result = await lint(component('<div className="text-[11px]" />'), filePath);

      expect(messagesMentioning(result, 'text-[11px]')).toEqual([]);
    },
  );
});

describe('R-GRD-3: customClassName prop', () => {
  // A component, not a DOM element: react/no-unknown-property already flags unknown DOM props.
  it('rejects a customClassName JSX attribute in libs/ui', async () => {
    const code = `import { Button } from '../button/Button';\n\n${component('<Button customClassName="x" />')}`;
    const result = await lint(code, UI_FILE);

    expect(result.errorCount).toBeGreaterThan(0);
    expect(messagesMentioning(result, 'customClassName')).not.toHaveLength(0);
  });

  it('rejects a customClassName JSX attribute in apps/web', async () => {
    const code = `import { Button } from '@aegis/ui';\n\n${component('<Button customClassName="x" />')}`;
    const result = await lint(code, WEB_FILE);

    expect(messagesMentioning(result, 'customClassName')).not.toHaveLength(0);
  });

  it('allows a className attribute on a component', async () => {
    const code = `import { Button } from '@aegis/ui';\n\n${component('<Button className="x" />')}`;
    const result = await lint(code, WEB_FILE);

    expect(result.messages).toEqual([]);
  });

  it('rejects a customClassName member of a props interface in libs/ui', async () => {
    const code =
      'export interface FakeProps {\n  customClassName?: string;\n}\n\n' +
      'export function Fake({ customClassName }: FakeProps) {\n' +
      '  return <div className={customClassName} />;\n}\n';
    const result = await lint(code, UI_FILE);

    expect(messagesMentioning(result, 'customClassName')).not.toHaveLength(0);
  });

  it('rejects a customClassName member of a props type in apps/web', async () => {
    const code =
      'export type FakeProps = { customClassName?: string };\n\n' +
      'export function Fake(props: FakeProps) {\n' +
      '  return <div className={props.customClassName} />;\n}\n';
    const result = await lint(code, WEB_FILE);

    expect(messagesMentioning(result, 'customClassName')).not.toHaveLength(0);
  });

  it('allows a className prop', async () => {
    const code =
      'export interface FakeProps {\n  className?: string;\n}\n\n' +
      'export function Fake({ className }: FakeProps) {\n' +
      '  return <div className={className} />;\n}\n';
    const result = await lint(code, UI_FILE);

    expect(result.messages).toEqual([]);
  });
});

describe('R-GRD-4: fixed data-testid in libs/ui', () => {
  it('rejects a fixed data-testid string in libs/ui production code', async () => {
    const result = await lint(component('<div data-testid="fake-root" />'), UI_FILE);

    expect(result.errorCount).toBeGreaterThan(0);
    expect(messagesMentioning(result, 'data-testid')).not.toHaveLength(0);
  });

  it('rejects a fixed data-testid string written as an expression', async () => {
    const result = await lint(component("<div data-testid={'fake-root'} />"), UI_FILE);

    expect(messagesMentioning(result, 'data-testid')).not.toHaveLength(0);
  });

  it('rejects a fixed fallback after the caller test id', async () => {
    const code =
      'export function Fake({ dataTestId }: { dataTestId?: string }) {\n' +
      "  return <div data-testid={dataTestId ?? 'kit-root'} />;\n}\n";
    const result = await lint(code, UI_FILE);

    expect(messagesMentioning(result, 'data-testid')).not.toHaveLength(0);
  });

  it('rejects a ternary between fixed test id strings', async () => {
    const code =
      'export function Fake({ open }: { open: boolean }) {\n' +
      "  return <div data-testid={open ? 'kit-open' : 'kit-closed'} />;\n}\n";
    const result = await lint(code, UI_FILE);

    expect(messagesMentioning(result, 'data-testid')).not.toHaveLength(0);
  });

  it('allows a data-testid passed in by the caller', async () => {
    const code =
      'export function Fake({ dataTestId }: { dataTestId?: string }) {\n' +
      '  return <div data-testid={dataTestId} />;\n}\n';
    const result = await lint(code, UI_FILE);

    expect(result.messages).toEqual([]);
  });

  it('does not check a fixed data-testid in apps/web', async () => {
    const result = await lint(component('<div data-testid="fake-root" />'), WEB_FILE);

    expect(result.messages).toEqual([]);
  });

  it('does not check a fixed data-testid in a libs/ui test file', async () => {
    const result = await lint(component('<div data-testid="fake-root" />'), UI_TEST_FILE);

    expect(messagesMentioning(result, 'data-testid')).toEqual([]);
  });
});
