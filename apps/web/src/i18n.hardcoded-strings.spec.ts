import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// R-STR-1 (docs-internal/product/translations.md): every user-facing string in apps/web goes through the
// dictionary. This guard parses the source and lists English text written straight into the code.

const SRC = path.dirname(fileURLToPath(import.meta.url));

/** Exact strings that are not language: brands, products, symbols, code and file names. */
const ALLOWED = new Map<string, string>([
  ['Aegis', 'product brand name'],
  ['AEGIS', 'product brand name, logo lettering'],
  ['DayZ', 'game brand name'],
  ['SteamCMD', 'third-party tool name'],
  ['RCON', 'protocol name'],
  ['BattlEye', 'anti-cheat product name'],
  ['PID', 'process id abbreviation, same in every language'],
  ['·', 'separator symbol'],
  ['English', 'language name, shown in its own language'],
  ['Українська', 'language name, shown in its own language'],
  ['serverDZ.cfg', 'file name'],
  ['init.c', 'file name'],
  ['db/', 'folder name'],
  ['@CF', 'example mod folder name (code)'],
  ['@folderName', 'mod folder placeholder (code)'],
  ['-limitFPS', 'DayZ launch parameter (code)'],
  ['-cpuCount', 'DayZ launch parameter (code)'],
  ['public', 'Steam branch id (code)'],
  ['steamcommunity.com/dev/apikey', 'URL'],
  ['operator@dayz-node.local', 'example email address'],
  ['Aa', 'font sample glyphs'],
]);

/** JSX attributes whose string value is read or seen by the user. */
const TEXT_ATTRIBUTES = new Set([
  'aria-label',
  'title',
  'placeholder',
  'label',
  'description',
  'alt',
  'helperText',
  'hint',
  'emptyText',
  'ariaLabel',
  'confirmLabel',
  'cancelLabel',
  'subtitle',
  'tooltip',
  'loadingText',
  'emptyDescription',
  'emptyLabel',
  'markAsInstalledDescription',
  'actionLabel',
]);

/**
 * Exact `new Error('…')` texts in features and components that never reach the screen:
 * developer guards for misuse of a hook or provider. Anything else a hook throws can end up
 * in a toast or an inline message, so it must come from the dictionary.
 */
const ALLOWED_ERRORS = new Map<string, string>([
  [
    'useAuth should be used within <AuthProvider />',
    'developer guard, hook used outside its provider',
  ],
  [
    'useTheme must be used within a <ThemeProvider />',
    'developer guard, hook used outside its provider',
  ],
  ['no clipboard', 'internal rejection, ErrorPage shows its own copy-failed text'],
]);

/** Calls whose arguments at these positions are a visible title or description. */
const NOTIFY_TEXT_ARGUMENTS = new Map<string, readonly number[]>([
  ['notifyApiError', [1, 2]],
  ['notifyInfo', [0, 1]],
  ['showToast.success', [0, 1]],
  ['showToast.error', [0, 1]],
  ['showToast.warning', [0, 1]],
  ['showToast.info', [0, 1]],
]);

/** Parameter names whose string default value is shown to the user. */
const TEXT_PARAMETER = /(title|description|label|message|text)$/i;

/** Object properties in .ts files whose string value is shown to the user. */
const TEXT_PROPERTIES = new Set(['title', 'description', 'label']);

const LATIN_LETTER = /[A-Za-z]/;

const isTestFile = (file: string) => /\.(test|spec|stories)\.tsx?$/.test(file);
const inTestFolder = (file: string) =>
  /(^|[\\/])(__tests__|__fixtures__|__mocks__)[\\/]/.test(file);

function sourceFiles(dir: string, extension: '.ts' | '.tsx'): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter(file => file.endsWith(extension) && !isTestFile(file) && !inTestFolder(file))
    .map(file => path.join(dir, file));
}

function isUserText(text: string): boolean {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  return LATIN_LETTER.test(trimmed) && !ALLOWED.has(trimmed);
}

/** A string literal, or a template literal without expressions. */
function literalText(node: ts.Node | undefined): string | undefined {
  if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
    return node.text;
  }
  return undefined;
}

/** The fixed text of a literal, a template (its literal parts) or both branches of `a ? b : c`. */
function textsOf(node: ts.Node | undefined): string[] {
  if (!node) return [];
  const literal = literalText(node);
  if (literal !== undefined) return [literal];
  if (ts.isTemplateExpression(node)) {
    return [[node.head.text, ...node.templateSpans.map(span => span.literal.text)].join(' ')];
  }
  if (ts.isParenthesizedExpression(node)) return textsOf(node.expression);
  if (ts.isConditionalExpression(node)) {
    return [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)];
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

function notifyTexts(call: ts.CallExpression): string[] {
  const positions = NOTIFY_TEXT_ARGUMENTS.get(call.expression.getText()) ?? [];
  return positions.flatMap(index => textsOf(call.arguments[index]));
}

const inThrowingFolder = (file: string) =>
  /^(features|components)[\\/]/.test(path.relative(SRC, file));

/** Visible-text rules shared by .ts and .tsx files. */
function visitShared(file: string, node: ts.Node, report: (text: string) => void) {
  if (ts.isCallExpression(node)) notifyTexts(node).forEach(report);
  if (ts.isParameter(node) && ts.isIdentifier(node.name) && TEXT_PARAMETER.test(node.name.text)) {
    textsOf(node.initializer).forEach(report);
  }
  if (ts.isNewExpression(node) && node.expression.getText() === 'Error' && inThrowingFolder(file)) {
    textsOf(node.arguments?.[0])
      .filter(text => !ALLOWED_ERRORS.has(text))
      .forEach(report);
  }
}

function scan(file: string, visit: (node: ts.Node, report: (text: string) => void) => void) {
  const code = fs.readFileSync(file, 'utf8');
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const where = (node: ts.Node) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    return `${path.relative(SRC, file).replaceAll('\\', '/')}:${line + 1}`;
  };
  const walk = (node: ts.Node) => {
    visit(node, text => {
      if (isUserText(text)) found.push(`${where(node)}  ${JSON.stringify(text.trim())}`);
    });
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

function scanTsx(file: string): string[] {
  return scan(file, (node, report) => {
    if (ts.isJsxText(node)) report(node.text);
    // A string written as a JSX child: <p>{'3 to 32 characters'}</p> or {a ? 'On' : 'Off'}
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      textsOf(node.expression).forEach(report);
    }
    if (ts.isJsxAttribute(node) && TEXT_ATTRIBUTES.has(node.name.getText())) {
      textsOfJsxAttribute(node).forEach(report);
    }
    visitShared(file, node, report);
  });
}

const isTsTypeOrSchemaFile = (file: string) =>
  /(\.schema|\.types|\.d)\.ts$|[\\/]types\.ts$/.test(file);
// The dictionary itself is English by design.
const isLocaleFile = (file: string) =>
  /^core[\\/]i18n[\\/]locales[\\/]/.test(path.relative(SRC, file));

function scanTs(file: string): string[] {
  return scan(file, (node, report) => {
    if (
      ts.isPropertyAssignment(node) &&
      TEXT_PROPERTIES.has(node.name.getText().replace(/['"]/g, ''))
    ) {
      textsOf(node.initializer).forEach(report);
    }
    visitShared(file, node, report);
  });
}

describe('hard-coded user-facing strings (R-STR-1)', () => {
  it('has no English text in JSX, text attributes, notify calls or thrown errors', () => {
    const offenders = sourceFiles(SRC, '.tsx').flatMap(scanTsx);

    expect(offenders).toEqual([]);
  });

  it('has no English text values, notify texts, defaults or thrown errors in .ts code', () => {
    const offenders = sourceFiles(SRC, '.ts')
      .filter(file => !isTsTypeOrSchemaFile(file) && !isLocaleFile(file))
      .flatMap(scanTs);

    expect(offenders).toEqual([]);
  });
});
