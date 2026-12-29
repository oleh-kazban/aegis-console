/// <reference types="vite/client" />
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// R-LNG-6, D7 (docs-internal/product/translations.md): the kit reads every user-facing text from
// UiMessages, so the app dictionary can translate it. This guard parses the kit source and lists
// English text written straight into the code. The English defaults live in messages/**.

const sources = import.meta.glob(
  [
    './**/*.{ts,tsx}',
    '!./**/*.{test,spec,stories}.{ts,tsx}',
    '!./**/{__tests__,__fixtures__,__mocks__}/**',
    '!./**/*.d.ts',
    '!./messages/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

/** Exact strings that are not language: symbols and code tokens. Each with its reason. */
const ALLOWED = new Map<string, string>([
  ['&rarr;', 'HTML entity for an arrow symbol, not a word'],
  ['-error', 'DOM id suffix for aria-describedby (form-field/field-described-by.utils.ts)'],
  ['-hint', 'DOM id suffix for aria-describedby (form-field/field-described-by.utils.ts)'],
]);

/** JSX attributes whose string value is read or seen by the user. */
const TEXT_ATTRIBUTES = new Set([
  'aria-label',
  'aria-valuetext',
  'aria-roledescription',
  'title',
  'placeholder',
  'label',
  'alt',
  'description',
  'helperText',
  'hint',
  'emptyText',
  'emptyDescription',
  'ariaLabel',
  'confirmLabel',
  'cancelLabel',
  'clearLabel',
  'triggerLabel',
  'subtitle',
  'tooltip',
  'loadingText',
]);

/** Parameter, prop and variable names whose string value is shown to the user. */
const TEXT_NAME = /(label|text|title|placeholder|description|message|error|announcement|hint)$/i;

/** State setters whose string argument is shown or announced: setError, setLocalError, setAnnouncement… */
const TEXT_SETTER = /^set\w*(Error|Message|Announcement)$/;

const LATIN_LETTER = /[A-Za-z]/;

function isUserText(text: string): boolean {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  return LATIN_LETTER.test(trimmed) && !ALLOWED.has(trimmed);
}

/** The fixed text of a literal, a template (its literal parts) or the branches of `a ? b : c` / `a ?? b`. */
function textsOf(node: ts.Node | undefined): string[] {
  if (!node) return [];
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return [[node.head.text, ...node.templateSpans.map(span => span.literal.text)].join(' ')];
  }
  if (ts.isParenthesizedExpression(node)) return textsOf(node.expression);
  if (ts.isConditionalExpression(node)) {
    return [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)];
  }
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    return [...textsOf(node.left), ...textsOf(node.right)];
  }
  return [];
}

function textsOfJsxAttribute(attribute: ts.JsxAttribute): string[] {
  const { initializer } = attribute;
  if (!initializer) return [];
  if (ts.isStringLiteral(initializer)) return [initializer.text];
  if (ts.isJsxExpression(initializer)) return textsOf(initializer.expression);
  return [];
}

/** A text-named parameter default (`label = 'Close'`, `{ title = 'Done' }`) or variable. */
function isTextNamedBinding(
  node: ts.Node,
): node is ts.ParameterDeclaration | ts.BindingElement | ts.VariableDeclaration {
  return (
    (ts.isParameter(node) || ts.isBindingElement(node) || ts.isVariableDeclaration(node)) &&
    ts.isIdentifier(node.name) &&
    TEXT_NAME.test(node.name.text)
  );
}

function scan(file: string, code: string): string[] {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const visit = (node: ts.Node, report: (text: string) => void) => {
    if (ts.isJsxText(node)) report(node.text);
    // A string written as a JSX child: <p>{'Loading'}</p> or {a ? 'On' : 'Off'}
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      textsOf(node.expression).forEach(report);
    }
    if (ts.isJsxAttribute(node) && TEXT_ATTRIBUTES.has(node.name.getText())) {
      textsOfJsxAttribute(node).forEach(report);
    }
    if (isTextNamedBinding(node)) textsOf(node.initializer).forEach(report);
    // `error = 'Too large'` on an existing text-named variable.
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) &&
      TEXT_NAME.test(node.left.text)
    ) {
      textsOf(node.right).forEach(report);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      TEXT_SETTER.test(node.expression.text)
    ) {
      node.arguments.forEach(argument => textsOf(argument).forEach(report));
    }
  };
  const walk = (node: ts.Node) => {
    visit(node, text => {
      if (!isUserText(text)) return;
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      found.push(`${file.slice(2)}:${line + 1}  ${JSON.stringify(text.trim())}`);
    });
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

describe('hard-coded user-facing strings in the kit (R-LNG-6)', () => {
  it('scans the kit source and skips tests, stories and the messages folder', () => {
    const files = Object.keys(sources);

    expect(files).toContain('./confirmation/Confirmation.tsx');
    expect(files).toContain('./utils/date-formatter.ts');
    expect(files.filter(file => /\.(test|spec|stories)\.|^\.\/messages\//.test(file))).toEqual([]);
  });

  it('flags English JSX text, text attributes and text-named defaults (self-check)', () => {
    const code = [
      'export function X({ closeLabel = "Close", n }: { closeLabel?: string; n: number }) {',
      '  const ariaText = n > 0 ? `${n} unread` : "None unread";',
      '  return <b aria-label="Dismiss" title={ariaText}>Loading{"Saving"}</b>;',
      '}',
    ].join('\n');

    expect(scan('./x.tsx', code).map(entry => entry.split('  ')[1])).toEqual([
      '"Close"',
      '"unread"',
      '"None unread"',
      '"Dismiss"',
      '"Loading"',
      '"Saving"',
    ]);
  });

  it('flags English messages, errors, announcements and hints (self-check)', () => {
    const code = [
      'export function useX(errorMessage = "Too large") {',
      '  const hint = "Up to 5 MB";',
      '  let error: string | null = null;',
      '  error = "Invalid type";',
      '  setLocalError("Duplicate tag");',
      '  setAnnouncement(`Selected file`);',
      '  setExtraFileMessage(null);',
      '  setCount(3);',
      '  setStatusMessage("·");',
      '  return { errorMessage, hint, error };',
      '}',
    ].join('\n');

    expect(scan('./x.ts', code).map(entry => entry.split('  ')[1])).toEqual([
      '"Too large"',
      '"Up to 5 MB"',
      '"Invalid type"',
      '"Duplicate tag"',
      '"Selected file"',
    ]);
  });

  it('has no English text in JSX, text attributes or text-named defaults', () => {
    const offenders = Object.entries(sources).flatMap(([file, code]) => scan(file, code));

    expect(offenders).toEqual([]);
  });
});
