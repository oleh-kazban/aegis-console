import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, symlinkSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clean } from '../clean';
import { GENERATED_FILES } from '../modules';

// A path that `rm` refuses, standing in for a locked or protected file.
const locked = vi.hoisted(() => ({ name: '' }));

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const rm: typeof actual.rm = async (target, options) => {
    if (locked.name && String(target).endsWith(locked.name)) {
      throw new Error(`EPERM: operation not permitted, rm '${String(target)}'`);
    }
    return actual.rm(target, options);
  };
  return { ...actual, default: { ...actual, rm }, rm };
});

// Every case works in its own temporary folder: the cleanup never runs on this checkout.
const workspace = fileURLToPath(new URL('../..', import.meta.url));
const KEPT = [
  'modules/build-list.json',
  'modules/alpha/manifest.ts',
  'modules-external/beta/manifest.ts',
  'modules-external/beta/uncommitted.ts',
  'apps/server/src/main.ts',
  'apps/web/src/styles/styles.css',
  'apps/web/dist/kept.js',
  'node_modules/pkg/index.js',
  'manager-data/manager.db',
  'outside/precious.txt',
];
const REMOVED = [...GENERATED_FILES, 'dist/apps/web/index.html', 'dist/apps/server/main.js'];

let root: string;

async function put(file: string, content = 'x'): Promise<void> {
  const full = path.join(root, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}
const present = (files: readonly string[]) =>
  files.filter(file => existsSync(path.join(root, file)));

beforeEach(async () => {
  vi.stubEnv('AEGIS_MODULES_FILE', undefined);
  await mkdir(path.join(workspace, 'tmp'), { recursive: true });
  root = await mkdtemp(path.join(workspace, 'tmp', 'clean-spec-'));
  for (const file of [...KEPT, ...REMOVED]) await put(file);
  await put('modules/build-list.json', '[]');
});

afterEach(async () => {
  locked.name = '';
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe('clean', () => {
  it('removes the generated module files and dist/, and nothing else', async () => {
    await clean(root);

    expect(present(REMOVED)).toEqual([]);
    expect(existsSync(path.join(root, 'dist'))).toBe(false);
    expect(present(KEPT)).toEqual(KEPT);
  });

  it('succeeds when there is nothing to remove', async () => {
    await clean(root);

    await expect(clean(root)).resolves.toBeUndefined();
    expect(present(KEPT)).toEqual(KEPT);
  });

  it.each(['dist', 'dist/linked'])('does not follow a link at %s', async link => {
    await rm(path.join(root, 'dist'), { recursive: true });
    await mkdir(path.dirname(path.join(root, link)), { recursive: true });
    // A junction needs no elevation on Windows.
    symlinkSync(path.join(root, 'outside'), path.join(root, link), 'junction');

    await clean(root);

    expect(existsSync(path.join(root, 'dist'))).toBe(false);
    expect(readdirSync(path.join(root, 'outside'))).toEqual(['precious.txt']);
  });

  it.each([
    ['a missing extra list', undefined],
    ['a list that is not JSON', '{'],
    ['a bad edition name', '{"edition":"<b>","modules":[]}'],
    ['a list that names a missing module', '["ghost"]'],
  ])('removes nothing for %s and names the file', async (_name, content) => {
    if (content !== undefined) await put('lists/extra.json', content);
    vi.stubEnv('AEGIS_MODULES_FILE', 'lists/extra.json');

    await expect(clean(root)).rejects.toThrow(path.join(root, 'lists/extra.json'));
    expect(present(REMOVED)).toEqual(REMOVED);
  });

  it('fails with the path of a file it cannot remove', async () => {
    locked.name = 'dist';

    await expect(clean(root)).rejects.toThrow(path.join(root, 'dist'));
  });
});

describe('node scripts/clean.ts', () => {
  // A copy of the scripts in the temporary folder, which makes that folder their checkout.
  const run = () =>
    spawnSync(process.execPath, [path.join(root, 'scripts/clean.ts')], {
      cwd: path.join(root, 'outside'),
      encoding: 'utf8',
    });

  beforeEach(async () => {
    await mkdir(path.join(root, 'scripts'));
    for (const file of ['clean.ts', 'modules.ts']) {
      await copyFile(path.join(workspace, 'scripts', file), path.join(root, 'scripts', file));
    }
  });

  it('cleans its own checkout from any working folder and exits 0', () => {
    const result = run();

    expect(result.status, result.stderr).toBe(0);
    expect(present(REMOVED)).toEqual([]);
    expect(present(KEPT)).toEqual(KEPT);
  });

  it('exits non-zero, names the list and removes nothing', async () => {
    await put('modules/build-list.json', '["ghost"]');

    const result = run();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('build-list.json');
    expect(present(REMOVED)).toEqual(REMOVED);
  });
});

describe('package.json', () => {
  it('cleans before it builds, and offers the cleanup by itself', async () => {
    const { scripts } = JSON.parse(
      await readFile(path.join(workspace, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };

    expect(scripts.build).toBe('node scripts/clean.ts && nx run-many -t build');
    expect(scripts['clean:modules']).toBe('node scripts/clean.ts');
  });
});
