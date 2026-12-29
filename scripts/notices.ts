// Third-party notices of the release package (DSM-00416).
// Run by plain `node`: erasable TypeScript only, no path aliases.
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

/** Shipped, but never seen as a web module id: CSS `@import` and helpers that build tools inject. */
export const BUILD_EMITTED = [
  'tailwindcss',
  '@fontsource/inter',
  '@fontsource/ibm-plex-mono',
  'vite',
  'rolldown',
  'esbuild',
];

type Component = {
  name: string;
  version: string;
  license: string;
  parent?: string;
  texts: string[];
};

const LICENSE_FILE = /^(licen[cs]e|copying|unlicense|notice)([-.].*)?$/i;
const SEPARATOR = '='.repeat(80);

/** The package folder of a module id, or `undefined` outside `node_modules`. */
export function packageDirOf(moduleId: string): string | undefined {
  if (moduleId.includes('\0')) return undefined;
  const id = moduleId.split('?')[0].replaceAll('\\', '/');
  const marker = 'node_modules/';
  const at = id.lastIndexOf(marker);
  if (at < 0) return undefined;
  const start = at + marker.length;
  const [first, second] = id.slice(start).split('/');
  return id.slice(0, start) + (first.startsWith('@') ? `${first}/${second}` : first);
}

/** Writes the package folders that the web bundle holds code from, as a JSON list, to `file`. */
export function bundledPackagesPlugin(file: string): Plugin {
  return {
    name: 'aegis-bundled-packages',
    async generateBundle(_options, bundle) {
      const folders = new Set<string>();
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const id of chunk.moduleIds) {
          const folder = packageDirOf(id);
          if (folder) folders.add(folder);
        }
      }
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify([...folders].sort(), null, 2));
    },
  };
}

async function readText(file: string): Promise<string> {
  const text = await readFile(file, 'utf8');
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trimEnd();
}

async function readManifest(
  dir: string,
): Promise<{ name: string; version: string; license?: unknown }> {
  return JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
}

/** Every package folder under a `node_modules` folder, scoped and nested ones included. */
async function installedPackages(modules: string): Promise<string[]> {
  const folders: string[] = [];
  const entries = await readdir(modules, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
    const dir = path.join(modules, entry.name);
    if (entry.name.startsWith('@')) {
      folders.push(...(await installedPackages(dir)));
      continue;
    }
    folders.push(dir);
    const nested = path.join(dir, 'node_modules');
    if (existsSync(nested)) folders.push(...(await installedPackages(nested)));
  }
  return folders;
}

/** `texts` is empty when neither the package nor `scripts/licenses/` has a license text. */
async function packageComponent(root: string, dir: string): Promise<Component> {
  const { name, version, license } = await readManifest(dir);
  const files = (await readdir(dir, { withFileTypes: true }))
    .filter(e => e.isFile() && LICENSE_FILE.test(e.name) && !/\.(js|ts|json)$/i.test(e.name))
    .map(e => e.name)
    .sort();
  let texts = await Promise.all(files.map(file => readText(path.join(dir, file))));
  if (files.every(file => /^notice/i.test(file))) {
    const supplied = path.join(root, 'scripts/licenses', suppliedName(name));
    texts = existsSync(supplied) ? [await readText(supplied), ...texts] : [];
  }
  return {
    name,
    version,
    license: typeof license === 'string' ? license : 'see text below',
    texts,
  };
}

function suppliedName(name: string): string {
  return `${name.replace('/', '__')}.txt`;
}

/** Code with its own license inside another package. */
async function embeddedComponents(
  root: string,
  dir: string,
  parent: Component,
): Promise<Component[]> {
  const supplied = (file: string) => readText(path.join(root, 'scripts/licenses', file));
  const shipped = `${parent.name} ${parent.version}`;
  if (parent.name === 'node-pty') {
    const winpty = path.join(dir, 'deps/winpty');
    const conpty = path.join(dir, 'third_party/conpty');
    const [conptyVersion] = (await readdir(conpty)).sort();
    if (!conptyVersion) throw new Error(`No ConPTY version folder in ${conpty}.`);
    return [
      {
        name: 'winpty',
        version: await readText(path.join(winpty, 'VERSION.txt')),
        license: 'MIT',
        parent: shipped,
        texts: [await readText(path.join(winpty, 'LICENSE'))],
      },
      {
        name: 'ConPTY',
        version: conptyVersion,
        license: 'MIT',
        parent: shipped,
        texts: [await supplied('conpty.txt')],
      },
    ];
  }
  if (parent.name === 'better-sqlite3') {
    const header = path.join(dir, 'deps/sqlite3/sqlite3.h');
    const version = /#define SQLITE_VERSION\s+"([^"]+)"/.exec(await readText(header))?.[1];
    if (!version) throw new Error(`No SQLITE_VERSION in ${header}.`);
    return [
      {
        name: 'SQLite',
        version,
        license: 'Public domain',
        parent: shipped,
        texts: [await supplied('sqlite.txt')],
      },
    ];
  }
  return [];
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function block({ name, version, license, parent, texts }: Component): string {
  const head = [`${name} ${version}`, `License: ${license}`];
  if (parent) head.push(`Shipped inside ${parent}`);
  return [head.join('\n'), ...texts].join('\n\n');
}

/** Writes `<pkg>/THIRD-PARTY-NOTICES.txt`, or throws and writes nothing. */
export async function writeNotices({
  root,
  pkg,
  version,
  nodeVersion,
  winswVersion,
}: {
  root: string;
  pkg: string;
  version: string;
  nodeVersion: string;
  /** Set for the Windows package, which holds WinSW in `service/`. */
  winswVersion?: string;
}): Promise<void> {
  const components = new Map<string, Component>();
  const missing = new Map<string, string>();
  const add = (component: Component) => {
    const key = `${component.name}@${component.version}`;
    if (component.texts.length === 0) missing.set(key, suppliedName(component.name));
    else components.set(key, component);
  };

  for (const dir of await installedPackages(path.join(pkg, 'app/node_modules'))) {
    const component = await packageComponent(root, dir);
    add(component);
    for (const embedded of await embeddedComponents(root, dir, component)) add(embedded);
  }

  const list = path.join(root, 'dist/apps/web-packages.json');
  const web = JSON.parse(await readFile(list, 'utf8')) as string[];
  // `rolldown` is not a root dependency: pnpm puts it beside the real `vite` folder.
  const emitted = BUILD_EMITTED.map(name =>
    name === 'rolldown'
      ? path.join(realpathSync(path.join(root, 'node_modules/vite')), '..', name)
      : path.join(root, 'node_modules', name),
  );
  for (const dir of [...web, ...emitted]) add(await packageComponent(root, dir));

  if (missing.size > 0) {
    const files = [...new Set(missing.values())].sort().map(file => `scripts/licenses/${file}`);
    const names = [...missing.keys()].sort().join(', ');
    throw new Error(`No license text for: ${names}. Add ${files.join(', ')}.`);
  }

  add({
    name: 'Node.js',
    version: nodeVersion,
    license: 'see bin/NODE-LICENSE',
    texts: ['The full license and copyright text is in bin/NODE-LICENSE.'],
  });

  if (winswVersion !== undefined) {
    add({
      name: 'WinSW',
      version: winswVersion,
      license: 'MIT',
      texts: [await readText(path.join(root, 'scripts/licenses/winsw.txt'))],
    });
  }

  const blocks = [...components.values()]
    .sort((a, b) => compare(a.name, b.name) || compare(a.version, b.version))
    .map(block);
  const header = [
    `Third-party notices for Aegis ${version}`,
    'This file lists the third-party software in this package, with its license and copyright texts.',
  ].join('\n');
  const text = [header, ...blocks].join(`\n\n${SEPARATOR}\n\n`);
  await writeFile(path.join(pkg, 'THIRD-PARTY-NOTICES.txt'), `${text}\n`);
}
