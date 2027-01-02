// Turns the module build list into the git-ignored files that pull the listed modules into the
// server bundle, the web bundle, the CSS and the module type check.
// Also run by plain `node`: erasable TypeScript only, no path aliases.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

export type ModuleEntry = {
  id: string;
  /** Root-relative, posix separators. */
  dir: string;
  external: boolean;
  server: boolean;
  web: boolean;
};

export const DEFAULT_LIST = 'modules/build-list.json';
export const MODULE_ID = /^[a-z0-9-]+$/;
const EDITION_MAX = 8;
// Letters, digits and single spaces only: the name goes into HTML and the bundle.
const EDITION = new RegExp(`^(?=.{1,${EDITION_MAX}}$)[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$`);

export const GENERATED_FILES = [
  'apps/server/src/modules.generated.ts',
  'apps/web/src/modules.generated.ts',
  'apps/web/src/styles/modules.generated.css',
  'modules/tsconfig.generated.json',
] as const;
const LOCATIONS = ['modules', 'modules-external'];

/** The core list, then the extra list `AEGIS_MODULES_FILE` names. A build takes both. */
export function listPaths(root: string): string[] {
  const extra = process.env.AEGIS_MODULES_FILE;
  const files = extra === undefined ? [DEFAULT_LIST] : [DEFAULT_LIST, extra];
  return files.map(file => path.resolve(root, file));
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Fail = (problem: string, value: string) => never;

const listSchema = z.union([
  z.array(z.string()).transform(modules => ({ edition: undefined, modules })),
  z.strictObject({ edition: z.string().regex(EDITION).optional(), modules: z.array(z.string()) }),
]);

function parseList(text: string): { edition?: string; modules: string[] } {
  return listSchema.parse(JSON.parse(text));
}

async function readIds(file: string, fail: Fail): Promise<string[]> {
  const text = await readFile(file, 'utf8').catch(() => fail('cannot read file', file));
  try {
    return parseList(text).modules;
  } catch (error) {
    return fail('not a module list', errorText(error));
  }
}

/** The edition name the app shows: the last one a list gives, else `CE`. */
export function readEdition(root: string): string {
  let edition = 'CE';
  for (const file of listPaths(root)) {
    const fail = (problem: string, value: string, cause: unknown): never => {
      throw new Error(`Module build list ${file}: ${problem} "${value}"`, { cause });
    };
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      return fail('cannot read file', file, error);
    }
    try {
      edition = parseList(text).edition ?? edition;
    } catch (error) {
      return fail('not a module list', errorText(error), error);
    }
  }
  return edition;
}

async function readModule(root: string, id: string, fail: Fail): Promise<ModuleEntry> {
  const found = LOCATIONS.filter(location => existsSync(path.join(root, location, id)));
  if (found.length > 1) fail('module found in both locations', id);
  const dir = `${found[0]}/${id}`;
  const has = (...parts: string[]) => existsSync(path.join(root, dir, ...parts));
  if (found.length === 0 || !has('manifest.ts')) fail('no module folder with a manifest.ts', id);

  const server = has('server');
  if (server && !has('server', 'index.ts')) fail('folder without an index file', `${dir}/server`);
  const web = has('web');
  if (web && !has('web', 'index.ts') && !has('web', 'index.tsx')) {
    fail('folder without an index file', `${dir}/web`);
  }

  const url = pathToFileURL(path.join(root, dir, 'manifest.ts')).href;
  const loaded = (await import(/* @vite-ignore */ url).catch((error: unknown) =>
    fail(`cannot load the manifest (${errorText(error)}) of`, id),
  )) as { manifest?: { id?: unknown } };
  if (loaded.manifest?.id !== id) {
    fail('manifest id differs from the folder name', `${String(loaded.manifest?.id)}" and "${id}`);
  }
  return { id, dir, external: found[0] === 'modules-external', server, web };
}

export async function resolveModules(root: string): Promise<ModuleEntry[]> {
  const entries: ModuleEntry[] = [];
  for (const file of listPaths(root)) {
    const fail: Fail = (problem, value) => {
      throw new Error(`Module build list ${file}: ${problem} "${value}"`);
    };
    const ids = await readIds(file, fail);
    const earlier = new Set(entries.map(entry => entry.id));
    for (const [index, id] of ids.entries()) {
      // Before any path is built from the id.
      if (!MODULE_ID.test(id)) fail('invalid module id', id);
      if (ids.indexOf(id) !== index) fail('repeated module id', id);
      if (earlier.has(id)) fail('module already in the core list', id);
      entries.push(await readModule(root, id, fail));
    }
  }
  return entries;
}

function partFile(entries: ModuleEntry[], part: 'server' | 'web'): string {
  const imports: string[] = [];
  const items = entries.map((entry, i) => {
    imports.push(`import { manifest as m${i} } from '../../../${entry.dir}/manifest';`);
    if (!entry[part]) return `  { manifest: m${i} },`;
    imports.push(`import * as p${i} from '../../../${entry.dir}/${part}';`);
    return `  { manifest: m${i}, part: p${i} },`;
  });
  return [
    '// Generated by scripts/modules.ts. Do not edit.',
    "import type { ModuleManifest } from '@aegis/module-api';",
    ...(part === 'web' ? ["import type { ModuleWeb } from './core/modules/module-web';"] : []),
    ...imports,
    '',
    `export const modules: readonly { manifest: ModuleManifest; part?: ${part === 'web' ? 'ModuleWeb' : 'object'} }[] = [`,
    ...items,
    '];',
    '',
  ].join('\n');
}

async function writeIfChanged(file: string, content: string): Promise<void> {
  const current = await readFile(file, 'utf8').catch(() => undefined);
  if (current === content) return;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

export async function generate(root: string): Promise<void> {
  const entries = await resolveModules(root);
  const sources = entries
    .filter(entry => entry.web)
    .map(entry => `@source '../../../../${entry.dir}/web';`);
  const tsconfig = {
    extends: './tsconfig.json',
    include: [
      './**/*.ts',
      './**/*.tsx',
      // Module code compiles core entries, which need core's global declarations.
      '../apps/server/src/types/*.d.ts',
      '../apps/web/src/**/*.d.ts',
      '../scripts/modules.ts',
      '../scripts/package.ts',
      '../scripts/smoke-package.ts',
      '../scripts/archive-package.ts',
      '../scripts/sign-release.ts',
      '../scripts/__tests__/module*.spec.ts',
      ...entries
        .filter(entry => entry.external)
        .flatMap(entry => [`../${entry.dir}/**/*.ts`, `../${entry.dir}/**/*.tsx`]),
    ],
  };
  const [server, web, css, types] = GENERATED_FILES;
  const files = {
    [server]: partFile(entries, 'server'),
    [web]: partFile(entries, 'web'),
    [css]: ['/* Generated by scripts/modules.ts. Do not edit. */', ...sources, ''].join('\n'),
    [types]: `${JSON.stringify(tsconfig, null, 2)}\n`,
  };
  for (const [file, content] of Object.entries(files)) {
    await writeIfChanged(path.join(root, file), content);
  }
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.name !== 'node_modules' && entry.name !== '.git')
    .flatMap(entry => {
      const full = path.join(dir, entry.name);
      if (!entry.isSymbolicLink()) return entry.isDirectory() ? filesUnder(full) : [full];
      // A link is followed, as a bundler follows it; a dangling one has nothing to hash.
      // shortcut: a link to its own parent ends the walk; track real paths if a module needs one.
      const target = statSync(full, { throwIfNoEntry: false });
      if (!target) return [];
      return target.isDirectory() ? filesUnder(full) : [full];
    })
    .sort();
}

/** Never throws: an error becomes part of the hashed text, so that only `generate` reports it. */
export function hashModules(root: string): string {
  const hash = createHash('sha256');
  // Every value is followed by a separator, so that adjacent values cannot run together.
  const add = (value: string | Buffer) => hash.update(value).update('\0');
  try {
    const ids = listPaths(root).flatMap(file => {
      add(file);
      const text = readFileSync(file, 'utf8');
      add(text);
      return parseList(text).modules;
    });
    for (const id of ids.filter(value => MODULE_ID.test(value))) {
      for (const location of LOCATIONS) {
        const dir = path.join(root, location, id);
        if (!existsSync(dir)) continue;
        for (const source of filesUnder(dir)) {
          add(path.relative(root, source).replaceAll('\\', '/'));
          add(readFileSync(source));
        }
      }
    }
  } catch (error) {
    add(errorText(error));
  }
  return hash.digest('hex');
}

if (import.meta.main) {
  try {
    if (process.argv.includes('--hash')) console.log(hashModules(process.cwd()));
    else await generate(process.cwd());
  } catch (error) {
    console.error(errorText(error));
    process.exitCode = 1;
  }
}
