import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, mergeConfig } from 'vitest/config';

import { coverageDirectory, libEntry, sharedVitestConfig } from '../../vitest.shared.ts';

const projectDir = path.dirname(fileURLToPath(import.meta.url));

export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    root: projectDir,
    plugins: [react()],
    resolve: {
      alias: {
        '@aegis/api-contracts': libEntry('api-contracts'),
        '@aegis/ui': path.join(projectDir, 'src'),
      },
    },
    test: {
      // guardrails.lint.spec.ts loads ESLint (and the Nx native module): in a worker thread next to
      // the other files the process segfaults, so the kit runs in child processes.
      pool: 'forks',
      environment: 'jsdom',
      // Vitest blanks css modules by default; the token tests read the css files as text (?raw).
      css: { include: [/\.css\?raw$/] },
      setupFiles: [path.join(projectDir, 'test-setup.ts')],
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      coverage: {
        reportsDirectory: coverageDirectory(projectDir),
        include: ['src/**/*.tsx'],
        exclude: [
          'src/**/*.stories.{ts,tsx}',
          'src/**/*.types.ts',
          'src/styles/**',
          'src/**/*.{test,spec}.tsx',
          'src/**/*.d.ts',
        ],
      },
    },
  }),
);
