import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, mergeConfig } from 'vitest/config';

import { coverageDirectory, libEntry, sharedVitestConfig } from '../../vitest.shared.ts';

const projectDir = path.dirname(fileURLToPath(import.meta.url));

export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    root: projectDir,
    resolve: {
      alias: {
        // The longer key first: an alias also matches the paths under it.
        '@aegis/module-api/server/testing': path.join(
          projectDir,
          'src/module-api/__fixtures__/testing.ts',
        ),
        '@aegis/module-api/server': path.join(projectDir, 'src/module-api/index.ts'),
        '@aegis/api-client': libEntry('api-client'),
        '@aegis/api-contracts': libEntry('api-contracts'),
        '@aegis/database': libEntry('database'),
        '@aegis/dayz-config': libEntry('dayz-config'),
        '@aegis/platform': libEntry('platform'),
        '@aegis/rcon': libEntry('rcon'),
        '@aegis/server': path.join(projectDir, 'src'),
      },
    },
    test: {
      coverage: {
        reportsDirectory: coverageDirectory(projectDir),
        exclude: ['src/main.ts', 'src/types/**', 'src/modules.generated.ts'],
      },
    },
  }),
);
