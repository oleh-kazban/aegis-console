import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

import { readEdition } from '../../scripts/modules.ts';
import { bundledPackagesPlugin } from '../../scripts/notices.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(__dirname, '../..');
// Fills `index.html` and `core/edition.ts`. Set here so the name comes only from a module list.
process.env.VITE_AEGIS_EDITION = readEdition(workspaceRoot);

export default defineConfig({
  root: __dirname,
  plugins: [
    react(),
    tailwindcss(),
    // Outside `outDir`: the list holds local paths and must not be served or packaged.
    bundledPackagesPlugin(path.resolve(workspaceRoot, 'dist/apps/web-packages.json')),
  ],
  build: {
    outDir: path.resolve(workspaceRoot, 'dist/apps/web'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      // The longer key first: an alias also matches the paths under it.
      '@aegis/module-api/web/testing': path.resolve(
        __dirname,
        'src/module-api/__fixtures__/testing',
      ),
      '@aegis/module-api/web': path.resolve(__dirname, 'src/module-api'),
      '@aegis/api-contracts': path.resolve(workspaceRoot, 'libs/api-contracts/src'),
      '@aegis/api-client': path.resolve(workspaceRoot, 'libs/api-client/src'),
      '@aegis/dayz-config': path.resolve(workspaceRoot, 'libs/dayz-config/src'),
      '@aegis/ui': path.resolve(workspaceRoot, 'libs/ui/src'),
      '@aegis/web': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 4200,
    host: 'localhost',
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL || 'http://127.0.0.1:5000',
        changeOrigin: true,
        // When the API goes away mid-response (e.g. it restarts on a code change), end the
        // browser's side too. Otherwise a proxied SSE stream stays open and silent, and live
        // updates never reconnect until the page is reloaded.
        configure: proxy => {
          proxy.on('proxyRes', (proxyRes, _req, res) => {
            proxyRes.on('close', () => {
              if (!res.writableEnded) {
                res.destroy();
              }
            });
          });
        },
      },
    },
  },
});
