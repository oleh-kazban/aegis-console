// For more info, see https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
import { fixupPluginRules } from '@eslint/compat';
import js from '@eslint/js';
import nxEslintPlugin from '@nx/eslint-plugin';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import sonarjs from 'eslint-plugin-sonarjs';
import storybook from 'eslint-plugin-storybook';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { listedExternalIds, moduleBoundaries } from './scripts/eslint/module-boundaries.js';

const reactPlugin = fixupPluginRules(react);

// R-GRD-1: a Tailwind class whose value is arbitrary (`text-[11px]`, `[mask-type:alpha]`) must
// use a token, or a CSS variable (`[var(--...)]`). Variant selectors (`data-[state=open]:`) are
// not values; only the last segment of a class is checked. An opacity modifier (`/[0.5]`) counts too.
const ARBITRARY_UTILITY = /^!?-?([a-z][\w-]*-)?\[([^\]]+)\]!?$/;
const ARBITRARY_MODIFIER = /^\[([^\]]+)\]!?$/;
// A bracket with no utility prefix is a class only as an arbitrary property (`[prop:value]`);
// otherwise it is a CSS attribute selector (`[role="tab"]`) or log text (`[LocalStorage]`).
const ARBITRARY_PROPERTY = /^-{0,2}[a-z][\w-]*:/;

/** `var(--x)`, also with a type hint (`length:var(--x)`). */
const isCssVariable = value => value.replace(/^[a-z-]+:(?=var\(--)/, '').startsWith('var(--');

/** True when the class has an arbitrary value or modifier that is not a CSS variable. */
function isArbitraryValue(className) {
  const [utility, modifier = ''] = classSegments(classSegments(className, ':').at(-1), '/');
  const arbitraryModifier = ARBITRARY_MODIFIER.exec(modifier);
  if (arbitraryModifier && !isCssVariable(arbitraryModifier[1])) return true;
  const match = ARBITRARY_UTILITY.exec(utility);
  if (!match || isCssVariable(match[2])) return false;
  return Boolean(match[1]) || ARBITRARY_PROPERTY.test(match[2]);
}

/** Splits `a:b-[x:y]:c` on the separators that sit outside brackets. */
function classSegments(className, separator) {
  const segments = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < className.length; i++) {
    const char = className[i];
    if (char === '[') depth++;
    else if (char === ']') depth--;
    else if (char === separator && depth === 0) {
      segments.push(className.slice(start, i));
      start = i + 1;
    }
  }
  segments.push(className.slice(start));
  return segments;
}

const noArbitraryValue = {
  meta: {
    type: 'problem',
    messages: {
      arbitrary:
        'Tailwind arbitrary value "{{className}}": use a token or a [var(--...)] value, or add an eslint-disable-next-line comment with the reason.',
    },
    schema: [],
  },
  create(context) {
    const check = (node, text) => {
      for (const className of text.split(/\s+/)) {
        if (isArbitraryValue(className)) {
          context.report({ node, messageId: 'arbitrary', data: { className } });
        }
      }
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

const aegisPlugin = {
  rules: { 'no-arbitrary-value': noArbitraryValue, 'module-boundaries': moduleBoundaries },
};

// The generated files are the one place where core names a module. External modules are read
// only when the build list names them.
export const moduleIgnores = [
  '**/modules.generated.ts',
  'modules-external/*',
  ...listedExternalIds(import.meta.dirname).map(id => `!modules-external/${id}`),
];

const MODULE_WEB = '{modules,modules-external}/*/web/**';

// R-GRD-3: `className` is the only class prop.
const NO_CUSTOM_CLASS_NAME = [
  {
    selector: "JSXAttribute[name.name='customClassName']",
    message: 'Use className, not customClassName.',
  },
  {
    selector: "TSPropertySignature[key.name='customClassName']",
    message: 'Use className, not customClassName.',
  },
];

// R-GRD-4: a kit component takes its data-testid from the caller, with no fixed fallback either.
const FIXED_STRING = ':matches(Literal, TemplateLiteral[expressions.length=0])';
const TEST_ID_VALUE = "JSXAttribute[name.name='data-testid'] > JSXExpressionContainer";
const NO_FIXED_TEST_ID = [
  "JSXAttribute[name.name='data-testid'] > Literal",
  `${TEST_ID_VALUE} > ${FIXED_STRING}`,
  `${TEST_ID_VALUE} > :matches(LogicalExpression, ConditionalExpression) > ${FIXED_STRING}`,
].map(selector => ({
  selector,
  message: 'A kit component must not set a fixed data-testid; pass the caller data-testid through.',
}));

export default tseslint.config(
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
  {
    ignores: [
      'dist/**',
      'release/**',
      'node_modules/**',
      '.nx/**',
      'tmp/**',
      'coverage/**',
      '...sandbox/**',
      '.github/**',
    ],
  },
  { ignores: moduleIgnores },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  sonarjs.configs.recommended,
  {
    plugins: {
      '@nx': nxEslintPlugin,
    },
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allowCircularSelfDependency: true,
          allow: [],
          depConstraints: [
            {
              sourceTag: 'scope:client',
              onlyDependOnLibsWithTags: ['scope:client', 'scope:contracts', 'scope:shared'],
            },
            {
              sourceTag: 'scope:server',
              onlyDependOnLibsWithTags: [
                'scope:server',
                'scope:contracts',
                'scope:shared',
                'scope:platform',
                'scope:database',
              ],
            },
            {
              sourceTag: 'scope:database',
              onlyDependOnLibsWithTags: ['scope:database', 'scope:contracts', 'scope:shared'],
            },
            {
              sourceTag: 'scope:contracts',
              onlyDependOnLibsWithTags: ['scope:contracts'],
            },
            {
              sourceTag: 'scope:shared',
              onlyDependOnLibsWithTags: ['scope:shared', 'scope:contracts'],
            },
          ],
        },
      ],
    },
  },
  {
    // `aegis/module-boundaries` is an allowlist and stricter; Nx would refuse the entries in apps.
    files: ['{modules,modules-external}/**/*.{ts,tsx}'],
    rules: { '@nx/enforce-module-boundaries': 'off' },
  },
  {
    files: ['**/*.{js,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true },
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      'simple-import-sort': simpleImportSort,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/array-type': [
        'error',
        {
          default: 'array',
          readonly: 'array',
        },
      ],
      '@typescript-eslint/no-non-null-assertion': 'error',
      'no-duplicate-imports': 'error',
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'export' },
        { blankLine: 'any', prev: 'export', next: 'export' },
      ],
      'simple-import-sort/imports': [
        'error',
        {
          groups: [
            ['^react'],
            ['^(?!@aegis|@dayz-server-manager)@?\\w'],
            ['^@aegis(/.*|$)', '^@dayz-server-manager(/.*|$)', '^@/'],
            ['^\\.\\.(?!/?$)', '^\\.\\./?$'],
            ['^\\./(?=.*/)(?!/?$)', '^\\.(?!/?$)', '^\\./?$'],
            ['^.+\\.s?css$'],
          ],
        },
      ],
      'simple-import-sort/exports': 'error',

      // --- SonarQube & Shift-Left Code Quality ---
      'sonarjs/cognitive-complexity': ['error', 15],
      'sonarjs/no-hardcoded-ip': 'warn',
      'sonarjs/todo-tag': 'warn',
      'max-depth': ['error', 4],
      'max-params': ['error', 4],
      'no-constant-binary-expression': 'error',
      'no-nested-ternary': 'error',
      'no-self-compare': 'error',
      'use-isnan': 'error',
    },
  },
  {
    files: ['apps/web/**/*.{js,ts,tsx}', 'libs/ui/**/*.{js,ts,tsx}', `${MODULE_WEB}/*.{js,ts,tsx}`],
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    settings: {
      react: { version: 'detect' },
    },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.flat.recommended.rules,
      'react/prop-types': 'off',
      'react/react-in-jsx-scope': 'off',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'libs/ui/**/*.{ts,tsx}', `${MODULE_WEB}/*.{ts,tsx}`],
    plugins: { aegis: aegisPlugin },
    rules: {
      'aegis/no-arbitrary-value': 'error',
      'no-restricted-syntax': ['error', ...NO_CUSTOM_CLASS_NAME],
    },
  },
  {
    files: ['**/*.{js,ts,tsx}'],
    plugins: { aegis: aegisPlugin },
    rules: { 'aegis/module-boundaries': 'error' },
  },
  {
    files: ['libs/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...NO_CUSTOM_CLASS_NAME, ...NO_FIXED_TEST_ID],
    },
  },
  {
    // R-NNA-1: tests, fixtures and stories may use `!`; production code may not.
    files: ['**/*.{spec,test}.{ts,tsx}', '**/__fixtures__/**', '**/*.stories.tsx'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    // R-GRD-1, R-GRD-4: tests and stories may use arbitrary values and fixed test ids.
    files: [
      '**/*.{spec,test}.{ts,tsx}',
      '**/__fixtures__/**',
      '**/*.stories.tsx',
      '**/.storybook/**',
    ],
    rules: {
      'aegis/no-arbitrary-value': 'off',
      'no-restricted-syntax': ['error', ...NO_CUSTOM_CLASS_NAME],
    },
  },
  {
    // Test tooling, not part of the project graph: each project's config extends the shared
    // workspace-root base (vitest.shared.ts) through a relative import.
    // `vite.config.ts` of the web app reads the module lists through `scripts/modules.ts`.
    files: ['**/vitest.config.ts', 'apps/web/vite.config.ts'],
    rules: {
      '@nx/enforce-module-boundaries': 'off',
    },
  },
  eslintConfigPrettier,
  storybook.configs['flat/recommended'],
);
