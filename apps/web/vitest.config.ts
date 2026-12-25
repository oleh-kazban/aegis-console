import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, mergeConfig } from 'vitest/config';

import { coverageDirectory, sharedVitestConfig, workspaceRoot } from '../../vitest.shared.ts';

const projectDir = path.dirname(fileURLToPath(import.meta.url));

export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    root: projectDir,
    plugins: [react()],
    resolve: {
      alias: {
        // The longer key first: an alias also matches the paths under it.
        '@aegis/module-api/web/testing': path.join(
          projectDir,
          'src/module-api/__fixtures__/testing.tsx',
        ),
        '@aegis/module-api/web': path.join(projectDir, 'src/module-api/index.ts'),
        '@aegis/api-contracts': path.join(workspaceRoot, 'libs/api-contracts/src'),
        '@aegis/api-client': path.join(workspaceRoot, 'libs/api-client/src'),
        '@aegis/dayz-config': path.join(workspaceRoot, 'libs/dayz-config/src'),
        '@aegis/ui': path.join(workspaceRoot, 'libs/ui/src'),
        '@aegis/web': path.join(projectDir, 'src'),
      },
    },
    test: {
      environment: 'jsdom',
      // In this order: the second isolates the specs from what the first one imports.
      setupFiles: [
        path.join(projectDir, 'test-setup.ts'),
        path.join(projectDir, '__fixtures__/test-setup.isolate.ts'),
      ],
      sequence: { setupFiles: 'list' },
      include: ['src/**/*.{test,spec}.tsx'],
      coverage: {
        reportsDirectory: coverageDirectory(projectDir),
        include: ['src/**/*.tsx'],
        exclude: [
          'src/**/*.types.ts',
          'src/**/*.schema.ts',
          'src/main.tsx',
          'src/router.tsx',
          'src/styles/**',
          'src/**/*.{test,spec}.tsx',
          'src/**/*.d.ts',
        ],
      },
    },
  }),
);
