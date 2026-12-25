import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, mergeConfig } from 'vitest/config';

import { resolveModules } from '../scripts/modules.ts';
import {
  coverageDirectory,
  libEntry,
  sharedVitestConfig,
  workspaceRoot,
} from '../vitest.shared.ts';

// Tracked modules are always checked; external ones only when the build list names them.
export default defineConfig(async () => {
  const external = (await resolveModules(workspaceRoot)).filter(entry => entry.external);

  return mergeConfig(
    sharedVitestConfig,
    defineConfig({
      root: workspaceRoot,
      plugins: [react()],
      resolve: {
        alias: {
          // The longer keys first: an alias also matches the paths under it.
          '@aegis/module-api/server/testing': path.join(
            workspaceRoot,
            'apps/server/src/module-api/__fixtures__/testing.ts',
          ),
          '@aegis/module-api/server': path.join(
            workspaceRoot,
            'apps/server/src/module-api/index.ts',
          ),
          '@aegis/module-api/web/testing': path.join(
            workspaceRoot,
            'apps/web/src/module-api/__fixtures__/testing.tsx',
          ),
          '@aegis/module-api/web': path.join(workspaceRoot, 'apps/web/src/module-api/index.ts'),
          '@aegis/module-api': path.join(workspaceRoot, 'libs/api-contracts/src/module-api.ts'),
          '@aegis/api-contracts': libEntry('api-contracts'),
          '@aegis/api-client': path.join(workspaceRoot, 'libs/api-client/src'),
          '@aegis/database': libEntry('database'),
          '@aegis/platform': libEntry('platform'),
          '@aegis/rcon': libEntry('rcon'),
          '@aegis/dayz-config': path.join(workspaceRoot, 'libs/dayz-config/src'),
          '@aegis/ui': path.join(workspaceRoot, 'libs/ui/src'),
          '@aegis/web': path.join(workspaceRoot, 'apps/web/src'),
        },
      },
      test: {
        passWithNoTests: true,
        // A native addon loaded by the repository lint config crashes a worker thread on exit.
        pool: 'forks',
        include: [
          'modules/**/*.{test,spec}.{ts,tsx}',
          'scripts/__tests__/module*.spec.ts',
          ...external.map(entry => `${entry.dir}/**/*.{test,spec}.{ts,tsx}`),
        ],
        coverage: {
          reportsDirectory: coverageDirectory(path.join(workspaceRoot, 'modules')),
          include: [
            'modules/*/**/*.{ts,tsx}',
            ...external.map(entry => `${entry.dir}/**/*.{ts,tsx}`),
          ],
          exclude: [
            'modules/**/*.{test,spec}.{ts,tsx}',
            'modules-external/**/*.{test,spec}.{ts,tsx}',
          ],
        },
      },
    }),
  );
});
