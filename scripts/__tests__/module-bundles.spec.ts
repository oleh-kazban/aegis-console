import tailwindcss from '@tailwindcss/vite';
import { build as esbuild } from 'esbuild';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as vite } from 'vite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { generate } from '../modules';

const workspace = fileURLToPath(new URL('../..', import.meta.url));

let root: string;

async function put(file: string, content: string): Promise<void> {
  const full = path.join(root, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}

/** A module with a manifest, server part, web part, utility class and own stylesheet. */
async function fixture(location: string, id: string, width: number): Promise<void> {
  const dir = `${location}/${id}`;
  await put(
    `${dir}/manifest.ts`,
    `export const manifest = { id: '${id}', name: { 'en-US': '${id}-NAMEKEY' } };\n`,
  );
  await put(`${dir}/server/index.ts`, `export const marker = '${id}-SERVERMARK';\n`);
  await put(
    `${dir}/web/index.ts`,
    `import './own.css';\nexport const marker = '${id}-WEBMARK';\nexport const cls = 'w-[${width}px]';\n`,
  );
  await put(`${dir}/web/own.css`, `.${id}-CSSMARK { color: red; }\n`);
}

/** Every built file, source maps included, as one string. */
async function contents(dir: string): Promise<string> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries.filter(entry => entry.isFile());
  const texts = await Promise.all(
    files.map(entry => readFile(path.join(entry.parentPath, entry.name), 'utf8')),
  );
  return texts.join('\n');
}

async function buildBoth(): Promise<{ server: string; web: string }> {
  await generate(root);
  await esbuild({
    entryPoints: [path.join(root, 'apps/server/src/main.ts')],
    bundle: true,
    platform: 'node',
    target: 'node26',
    format: 'esm',
    packages: 'external',
    sourcemap: true,
    outfile: path.join(root, 'dist/server/main.js'),
    logLevel: 'silent',
  });
  await vite({
    root: path.join(root, 'apps/web'),
    configFile: false,
    logLevel: 'silent',
    plugins: [tailwindcss()],
    build: { outDir: path.join(root, 'dist/web'), emptyOutDir: true, sourcemap: true },
  });
  return {
    server: await contents(path.join(root, 'dist/server')),
    web: await contents(path.join(root, 'dist/web')),
  };
}

let listed: { server: string; web: string };
let empty: { server: string; web: string };

beforeAll(async () => {
  vi.stubEnv('AEGIS_MODULES_FILE', undefined);
  await mkdir(path.join(workspace, 'tmp'), { recursive: true });
  root = await mkdtemp(path.join(workspace, 'tmp', 'module-bundles-'));

  await fixture('modules', 'tracked-in', 1111);
  await fixture('modules-external', 'external-in', 2222);
  await fixture('modules', 'tracked-out', 3333);
  await fixture('modules-external', 'external-out', 4444);

  const use = "import { modules } from './modules.generated';\n";
  await put('apps/server/src/main.ts', `${use}console.log(modules);\n`);
  await put(
    'apps/web/src/main.ts',
    `${use}import './styles/theme.css';\n(window as any).__dsmModules = modules;\n`,
  );
  await put(
    'apps/web/src/styles/theme.css',
    "@import 'tailwindcss';\n@import './modules.generated.css';\n",
  );
  await put('apps/web/index.html', '<script type="module" src="/src/main.ts"></script>\n');

  await put('modules/build-list.json', '["tracked-in","external-in"]');
  listed = await buildBoth();
  await put('modules/build-list.json', '[]');
  empty = await buildBoth();
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe('a listed module', () => {
  it.each(['tracked-in', 'external-in'])('%s reaches the server bundle', id => {
    expect(listed.server).toContain(`${id}-SERVERMARK`);
    expect(listed.server).toContain(`${id}-NAMEKEY`);
  });

  it.each([
    ['tracked-in', '1111px'],
    ['external-in', '2222px'],
  ])('%s reaches the web bundle with its styles and utility classes', (id, width) => {
    expect(listed.web).toContain(`${id}-WEBMARK`);
    expect(listed.web).toContain(`${id}-CSSMARK`);
    // The compiled rule, not the class name that is also in the JS and the source map.
    expect(listed.web).toMatch(new RegExp(`width:\\s*${width}`));
  });
});

describe('an unlisted module', () => {
  it.each([
    ['tracked-out', '3333px'],
    ['external-out', '4444px'],
  ])('%s leaves nothing in either bundle', (id, width) => {
    expect(listed.server).not.toContain(id);
    expect(listed.web).not.toContain(id);
    expect(listed.web).not.toContain(width);
  });

  it.each(['tracked-in', 'external-in', '1111px', '2222px'])(
    'leaves no %s when the list is empty',
    text => {
      expect(empty.server).not.toContain(text);
      expect(empty.web).not.toContain(text);
    },
  );
});

describe('the app entry points', () => {
  it.each([
    ['apps/server/src/app/app.ts', "from '../modules.generated'"],
    ['apps/web/src/core/modules/module-registry.ts', "from '../../modules.generated'"],
    ['apps/web/src/styles/theme.css', "@import './modules.generated.css';"],
  ])('%s includes the generated file', async (file, statement) => {
    await expect(readFile(path.join(workspace, file), 'utf8')).resolves.toContain(statement);
  });
});
