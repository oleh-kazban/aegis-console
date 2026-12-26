// The two checks that need type information. Reading the types takes about as long as the whole
// normal lint, so they run apart from it: `pnpm lint:types`, and a job on every pull request.
import tseslint from 'typescript-eslint';

import base, { moduleIgnores } from './eslint.config.js';

export default [
  // Storybook's config folder is in no tsconfig.
  { ignores: ['**/.storybook/**', 'dist/**', ...moduleIgnores] },
  {
    files: ['{apps,libs,modules,modules-external}/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    // The code's eslint-disable comments name rules of these plugins, so ESLint must know them.
    plugins: Object.assign({}, ...base.map(config => config.plugins)),
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      '@typescript-eslint/no-deprecated': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  {
    // No tsconfig sits above this folder, so the generated module one is named.
    files: ['modules-external/**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: false, project: 'modules/tsconfig.generated.json' },
    },
  },
];
