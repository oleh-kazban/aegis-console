// This file has been automatically migrated to valid ESM format by Storybook.
import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';
import { createRequire } from 'node:module';
import path, { dirname, join } from 'path';

const require = createRequire(import.meta.url);

// Storybook treats `d:` and `D:` as different drives, and Nx can start it with either (TD-UI-001).
process.chdir(process.cwd().replace(/^[a-z]:/, drive => drive.toUpperCase()));

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(js|jsx|ts|tsx|mdx)'],
  staticDirs: ['../../../apps/web/public'],
  addons: [getAbsolutePath('@storybook/addon-a11y'), getAbsolutePath('@storybook/addon-docs')],
  framework: {
    name: getAbsolutePath('@storybook/react-vite'),
    options: {},
  },
  viteFinal: async config => {
    config.plugins = config.plugins || [];
    config.plugins.push(tailwindcss());

    config.resolve = config.resolve || {};
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      '@aegis/api-contracts': path.resolve(process.cwd(), 'libs/api-contracts/src/index.ts'),
      '@aegis/ui': path.resolve(process.cwd(), 'libs/ui/src'),
    };

    return config;
  },
};

export default config;

function getAbsolutePath(value: string): string {
  return dirname(require.resolve(join(value, 'package.json')));
}
